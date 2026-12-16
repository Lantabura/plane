/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, spyOn, test } from "bun:test";
import { PollingChangeSource } from "../src/change-source";
import { groupRows } from "../src/grouping";
import { MemberWatcher, type MemberReader, type ProjectChecksum, type ProjectMemberRow } from "../src/member-watch";
import { MembershipCache } from "../src/membership";
import type { ChangeRow } from "../src/types";
import { row } from "./helpers";

const NOW = 100n * 1_000_000n;

function fakeReader() {
  const state = {
    checksums: [] as ProjectChecksum[],
    members: {} as Record<string, ProjectMemberRow[]>,
    failChecksums: false,
    failMembersOf: false,
    membersCalls: [] as string[],
  };
  const reader: MemberReader = {
    async checksums() {
      if (state.failChecksums) throw new Error("grant missing");
      return state.checksums;
    },
    async membersOf(projectId) {
      state.membersCalls.push(projectId);
      if (state.failMembersOf) throw new Error("rows unavailable");
      return state.members[projectId] ?? [];
    },
  };
  return { state, reader };
}

const project = (projectId: string, checksum: string): ProjectChecksum => ({ projectId, workspaceId: "w1", checksum });

describe("MemberWatcher", () => {
  test("the first check only records", async () => {
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "a")];
    state.members.p1 = [{ id: "m1", userId: "alice" }];
    const watcher = new MemberWatcher(reader);
    expect(await watcher.check(NOW)).toEqual([]);
    expect(state.membersCalls).toEqual([]);
    expect(await watcher.check(NOW)).toEqual([]);
  });

  test("reports the member rows of a project whose checksum changed", async () => {
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "a"), project("p2", "x")];
    const watcher = new MemberWatcher(reader);
    await watcher.check(NOW);

    state.checksums = [project("p1", "b"), project("p2", "x")];
    state.members.p1 = [
      { id: "m1", userId: "alice" },
      { id: "m2", userId: "bob" },
    ];
    const rows = await watcher.check(NOW);
    expect(
      rows.map(({ table, id, projectId, workspaceId, userId, ts }) => [table, id, projectId, workspaceId, userId, ts])
    ).toEqual([
      ["project_members", "m1", "p1", "w1", "alice", NOW],
      ["project_members", "m2", "p1", "w1", "bob", NOW],
    ]);
    expect(state.membersCalls).toEqual(["p1"]);
    // reported once
    expect(await watcher.check(NOW)).toEqual([]);
  });

  test("a project that appears is reported, one that disappears is forgotten", async () => {
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "a")];
    const watcher = new MemberWatcher(reader);
    await watcher.check(NOW);

    state.checksums = [project("p2", "n")];
    state.members.p2 = [{ id: "m9", userId: "carol" }];
    expect((await watcher.check(NOW)).map((r) => r.id)).toEqual(["m9"]);

    state.checksums = [project("p1", "a"), project("p2", "n")];
    state.members.p1 = [{ id: "m1", userId: "alice" }];
    expect((await watcher.check(NOW)).map((r) => r.id)).toEqual(["m1"]);
  });

  test("looks only on every Nth poll", async () => {
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "a")];
    const watcher = new MemberWatcher(reader, 3);
    await watcher.check(NOW);
    state.checksums = [project("p1", "b")];
    state.members.p1 = [{ id: "m1", userId: "alice" }];
    expect(await watcher.check(NOW)).toEqual([]);
    expect(await watcher.check(NOW)).toEqual([]);
    expect((await watcher.check(NOW)).map((r) => r.id)).toEqual(["m1"]);
  });

  test("a failing check does not throw, and the next one still sees the change", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "a")];
    const watcher = new MemberWatcher(reader);
    await watcher.check(NOW);

    state.failChecksums = true;
    expect(await watcher.check(NOW)).toEqual([]);

    state.failChecksums = false;
    state.checksums = [project("p1", "b")];
    state.failMembersOf = true;
    expect(await watcher.check(NOW)).toEqual([]);

    state.failMembersOf = false;
    state.members.p1 = [{ id: "m1", userId: "alice" }];
    expect((await watcher.check(NOW)).map((r) => r.id)).toEqual(["m1"]);
    log.mockRestore();
  });

  test("a failure at the first check leaves the baseline for the next one", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    const { state, reader } = fakeReader();
    state.failChecksums = true;
    const watcher = new MemberWatcher(reader);
    expect(await watcher.check(NOW)).toEqual([]);
    state.failChecksums = false;
    state.checksums = [project("p1", "a")];
    expect(await watcher.check(NOW)).toEqual([]);
    expect(state.membersCalls).toEqual([]);
    log.mockRestore();
  });
});

describe("a re-added member through the polling source", () => {
  function setup() {
    const { state, reader } = fakeReader();
    state.checksums = [project("p1", "before")];
    state.members.p1 = [
      { id: "m1", userId: "alice" },
      { id: "m2", userId: "bob" },
    ];
    const timestamps: ChangeRow[] = [];
    const source = new PollingChangeSource(
      {
        async now() {
          return NOW;
        },
        async changesSince() {
          return timestamps;
        },
      },
      { pollMs: 1500, members: reader, clock: () => 0 }
    );
    const batches: ChangeRow[][] = [];
    source.listen((rows) => void batches.push(rows));
    return { state, timestamps, source, batches };
  }

  test("expires the cache of the users and sends the member entity event", async () => {
    const { state, source, batches } = setup();
    const loads: string[] = [];
    const cache = new MembershipCache(async (userId) => {
      loads.push(userId);
      return { projects: new Set(), workspaces: new Set() };
    });
    await cache.get("bob");

    await source.tick();
    expect(batches).toEqual([]);

    // bob is added again: is_active flips, updated_at does not move
    state.checksums = [project("p1", "after")];
    await source.tick();
    expect(batches).toHaveLength(1);
    cache.invalidate(batches[0]);
    await cache.get("bob");
    expect(loads).toEqual(["bob", "bob"]);

    expect(groupRows(batches[0])).toEqual([
      {
        to: { project: "p1" },
        event: "entity",
        data: { v: 1, w: "w1", p: "p1", e: "member", ids: ["m1", "m2"], a: [null] },
      },
      {
        to: { user: "alice" },
        event: "entity",
        data: { v: 1, w: "w1", p: null, e: "project", ids: ["p1"], a: [null] },
      },
      { to: { user: "bob" }, event: "entity", data: { v: 1, w: "w1", p: null, e: "project", ids: ["p1"], a: [null] } },
    ]);
  });

  test("shares one event with the timestamp path when both see the change", async () => {
    const { state, timestamps, source, batches } = setup();
    await source.tick();
    state.checksums = [project("p1", "after")];
    timestamps.push(row("project_members", { id: "m2", userId: "bob", ts: NOW }));
    await source.tick();

    const events = groupRows(batches[0]).filter((event) => event.data.e === "member");
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({ e: "member", ids: ["m2", "m1"] });
  });

  test("nothing changes for a source without a member reader", async () => {
    const source = new PollingChangeSource(
      {
        async now() {
          return NOW;
        },
        async changesSince() {
          return [];
        },
      },
      { pollMs: 1500 }
    );
    const batches: ChangeRow[][] = [];
    source.listen((rows) => void batches.push(rows));
    await source.tick();
    await source.tick();
    expect(batches).toEqual([]);
  });
});
