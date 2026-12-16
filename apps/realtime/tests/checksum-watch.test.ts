/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { PollingChangeSource } from "../src/change-source";
import { changeRow, ChecksumWatcher, type Checksum, type ChecksumReader } from "../src/checksum-watch";
import { groupRows } from "../src/grouping";
import type { ChangeRow } from "../src/types";
import { row } from "./helpers";

const NOW = 100n * 1_000_000n;

/** Like the estimate reader in db.ts: one row per changed estimate, no further query. */
function estimates(state: { checksums: Checksum[] }): ChecksumReader {
  return {
    name: "estimate",
    checksums: async () => state.checksums,
    rowsFor: async ({ key, projectId, workspaceId }, nowUs) => [
      changeRow({ table: "estimates", id: key, ts: nowUs, workspaceId, projectId }),
    ],
  };
}

/** Like the default state reader in db.ts: the checksum is the id of the default state. */
function defaults(state: { checksums: Checksum[] }): ChecksumReader {
  return {
    name: "default state",
    checksums: async () => state.checksums,
    rowsFor: async ({ checksum, projectId, workspaceId }, nowUs) => [
      changeRow({ table: "states", id: checksum || projectId, ts: nowUs, workspaceId, projectId }),
    ],
  };
}

const entry = (key: string, checksum: string, projectId = "p1"): Checksum => ({
  key,
  checksum,
  projectId,
  workspaceId: "w1",
});

function source(readers: ChecksumReader[]) {
  const s = new PollingChangeSource(
    { now: async () => NOW, changesSince: async () => [] },
    { pollMs: 1500, checksums: readers, clock: () => 0 }
  );
  const batches: ChangeRow[][] = [];
  s.listen((rows) => void batches.push(rows));
  return { s, batches };
}

describe("checksums without updated_at", () => {
  test("estimate points edited with bulk_update send an estimate event for that project", async () => {
    const state = { checksums: [entry("e1", "a"), entry("e2", "x", "p2")] };
    const { s, batches } = source([estimates(state)]);
    await s.tick();
    expect(batches).toEqual([]);

    state.checksums = [entry("e1", "b"), entry("e2", "x", "p2")];
    await s.tick();
    expect(groupRows(batches[0])).toEqual([
      {
        to: { project: "p1" },
        event: "entity",
        data: { v: 1, w: "w1", p: "p1", e: "estimate", ids: ["e1"], a: [null] },
      },
    ]);
    await s.tick();
    expect(batches).toHaveLength(1);
  });

  test("a new default state sends a state event naming it", async () => {
    const state = { checksums: [entry("p1", "s1")] };
    const { s, batches } = source([defaults(state)]);
    await s.tick();
    state.checksums = [entry("p1", "s2")];
    await s.tick();
    expect(groupRows(batches[0])).toEqual([
      { to: { project: "p1" }, event: "entity", data: { v: 1, w: "w1", p: "p1", e: "state", ids: ["s2"], a: [null] } },
    ]);
  });

  test("several readers share one batch", async () => {
    const e = { checksums: [entry("e1", "a")] };
    const d = { checksums: [entry("p1", "s1")] };
    const { s, batches } = source([estimates(e), defaults(d)]);
    await s.tick();
    e.checksums = [entry("e1", "b")];
    d.checksums = [entry("p1", "s2")];
    await s.tick();
    expect(batches).toHaveLength(1);
    expect(groupRows(batches[0]).map((event) => event.data.e)).toEqual(["estimate", "state"]);
  });
});

describe("groupRows: a user's own project list", () => {
  test("membership rows tell each user which of their projects changed, once per workspace", () => {
    const deliveries = groupRows([
      row("project_members", { id: "m1", userId: "bob", projectId: "p1" }),
      row("project_members", { id: "m2", userId: "bob", projectId: "p2" }),
      row("project_members", { id: "m3", userId: "carol", projectId: "p1", actorId: "bob" }),
    ]);
    expect(deliveries.filter((d) => "user" in d.to)).toEqual([
      {
        to: { user: "bob" },
        event: "entity",
        data: { v: 1, w: "w1", p: null, e: "project", ids: ["p1", "p2"], a: ["alice"] },
      },
      {
        to: { user: "carol" },
        event: "entity",
        data: { v: 1, w: "w1", p: null, e: "project", ids: ["p1"], a: ["bob"] },
      },
    ]);
  });

  test("project rows still go to the whole workspace", () => {
    expect(groupRows([row("projects", { id: "p1", projectId: "p1" })])).toEqual([
      {
        to: { workspace: "w1" },
        event: "entity",
        data: { v: 1, w: "w1", p: null, e: "project", ids: ["p1"], a: ["alice"] },
      },
    ]);
  });
});

describe("previous checksum", () => {
  test("rowsFor gets the checksum of the last check, undefined for a new key", async () => {
    const state = { checksums: [entry("k1", "a")] };
    const seen: (string | undefined)[] = [];
    const watcher = new ChecksumWatcher({
      name: "page",
      checksums: async () => state.checksums,
      rowsFor: async (_entry, _nowUs, previous) => {
        seen.push(previous);
        return [];
      },
    });
    await watcher.check(1n);
    state.checksums = [entry("k1", "b"), entry("k2", "c")];
    await watcher.check(2n);
    expect(seen).toEqual(["a", undefined]);
  });
});
