/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { PollingChangeSource, Watermark } from "../src/change-source";
import type { ChangeRow } from "../src/types";
import { row } from "./helpers";

const SECOND = 1_000_000n;
const at = (id: string, seconds: bigint) => row("issues", { id, ts: seconds * SECOND });
const ids = (rows: ChangeRow[]) => rows.map((r) => r.id);

describe("Watermark", () => {
  const start = () => new Watermark(100n * SECOND, 5n * SECOND);

  test("looks back by the overlap and reports each change once", () => {
    const watermark = start();
    expect(watermark.since).toBe(95n * SECOND);
    expect(ids(watermark.accept([at("a", 101n)], 101n * SECOND))).toEqual(["a"]);
    expect(watermark.since).toBe(96n * SECOND);
    expect(ids(watermark.accept([at("a", 101n)], 102n * SECOND))).toEqual([]);
  });

  test("reports a row committed late inside the overlap", () => {
    const watermark = start();
    watermark.accept([at("a", 110n)], 110n * SECOND);
    expect(ids(watermark.accept([at("a", 110n), at("late", 107n)], 111n * SECOND))).toEqual(["late"]);
  });

  test("reports the same row again when it changes again", () => {
    const watermark = start();
    watermark.accept([at("a", 101n)], 101n * SECOND);
    expect(ids(watermark.accept([at("a", 103n)], 103n * SECOND))).toEqual(["a"]);
  });

  test("does not repeat the newest row on a quiet database", () => {
    const watermark = start();
    watermark.accept([at("a", 101n)], 101n * SECOND);
    for (let hour = 1n; hour <= 3n; hour++) {
      expect(watermark.accept([at("a", 101n)], 101n * SECOND + hour * 3600n * SECOND)).toEqual([]);
    }
  });

  test("forgets rows the query can no longer return", () => {
    const watermark = start();
    watermark.accept([at("a", 101n), at("b", 102n)], 102n * SECOND);
    watermark.accept([at("c", 200n)], 200n * SECOND);
    expect(watermark.remembered).toBe(1);
  });

  test("a timestamp in the future does not move the mark past the database time", () => {
    const watermark = start();
    watermark.accept([at("skewed", 500n)], 101n * SECOND);
    expect(watermark.since).toBe(96n * SECOND);
  });
});

describe("PollingChangeSource", () => {
  function setup() {
    const state = { now: 0, failing: false, rows: [] as ChangeRow[], since: [] as bigint[] };
    const source = new PollingChangeSource(
      {
        async now() {
          if (state.failing) throw new Error("database down");
          return 100n * SECOND;
        },
        async changesSince(since) {
          state.since.push(since);
          return state.rows;
        },
      },
      { pollMs: 1500, clock: () => state.now }
    );
    const log: string[] = [];
    source.listen(
      (rows) => {
        log.push(`batch ${ids(rows).join(",")}`);
      },
      (reason) => log.push(`gap ${reason}`)
    );
    const poll = async (now: number, failing = false) => {
      state.now = now;
      state.failing = failing;
      await source.tick();
    };
    return { state, source, log, poll };
  }

  test("delivers each batch once, and nothing when nothing changed", async () => {
    const { state, log, poll } = setup();
    await poll(1500);
    state.rows = [at("a", 101n)];
    await poll(3000);
    await poll(4500);
    expect(log).toEqual(["batch a"]);
    expect(state.since[0]).toBe(95n * SECOND);
  });

  test("signals a gap before the batch after an outage longer than the overlap", async () => {
    const { state, source, log, poll } = setup();
    await poll(1500);
    await poll(3000, true);
    expect(source.lastPollError).toContain("database down");
    expect(source.lastPollOk).toBe(1500);
    await poll(9000, true);
    state.rows = [at("a", 101n)];
    await poll(10_500);

    expect(log).toEqual(["gap database unavailable", "batch a"]);
    expect(source.lastPollError).toBe("");
    expect(source.lastPollOk).toBe(10_500);
  });

  test("a short failure is covered by the overlap", async () => {
    const { log, poll } = setup();
    await poll(1500);
    await poll(3000, true);
    await poll(4500);
    expect(log).toEqual([]);
  });

  test("signals a gap when a batch cannot be delivered", async () => {
    const { state, source, poll } = setup();
    const gaps: string[] = [];
    source.listen(
      () => Promise.reject(new Error("boom")),
      (reason) => gaps.push(reason)
    );
    state.rows = [at("a", 101n)];
    await poll(1500);
    expect(gaps).toEqual(["delivery failed"]);
  });
});
