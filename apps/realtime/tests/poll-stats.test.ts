/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- polls run one after another */

import { describe, expect, spyOn, test } from "bun:test";
import { PollingChangeSource } from "../src/change-source";
import { PollStats, SlowPollWarning } from "../src/poll-stats";

describe("PollStats", () => {
  test("tracks the last, the maximum and the average of a window", () => {
    const stats = new PollStats(3);
    expect(stats.average).toBe(0);
    for (const ms of [10, 40, 20]) stats.record(ms);
    expect([stats.last, stats.max, stats.average]).toEqual([20, 40, 70 / 3]);

    stats.record(30); // 10 leaves the window
    expect([stats.last, stats.max, stats.average]).toEqual([30, 40, 30]);
    stats.record(5);
    stats.record(5);
    expect(stats.max).toBe(40);
    expect(stats.average).toBeCloseTo(40 / 3);
    expect(stats.count).toBe(6);
  });

  test("a negative duration counts as zero", () => {
    const stats = new PollStats();
    stats.record(-5);
    expect(stats.last).toBe(0);
  });
});

describe("SlowPollWarning", () => {
  test("warns above the limit, at most once a minute", () => {
    let now = 0;
    const warnings: string[] = [];
    const slow = new SlowPollWarning(
      500,
      (message) => warnings.push(message),
      () => now
    );
    slow.check(500);
    expect(warnings).toEqual([]);
    slow.check(800);
    expect(warnings).toEqual(["slow poll: 800 ms (limit 500 ms)"]);
    now = 59_999;
    slow.check(900);
    expect(warnings).toHaveLength(1);
    now = 60_000;
    slow.check(1200);
    expect(warnings).toHaveLength(2);
  });
});

describe("PollingChangeSource timing", () => {
  function setup(options: { slowPollMs?: number } = {}) {
    const state = { clock: 0, timer: 0, duration: 0, failing: false };
    const warnings: string[] = [];
    const source = new PollingChangeSource(
      {
        async now() {
          // a poll takes `duration` ms on the monotonic timer
          state.timer += state.duration;
          if (state.failing) throw new Error("database down");
          return 100_000_000n;
        },
        async changesSince() {
          return [];
        },
      },
      {
        pollMs: 1500,
        clock: () => state.clock,
        timer: () => state.timer,
        warn: (message) => warnings.push(message),
        ...options,
      }
    );
    return { state, source, warnings };
  }

  test("reports the last, the average and the maximum poll duration", async () => {
    const { state, source } = setup();
    for (const ms of [10, 30, 20]) {
      state.duration = ms;
      await source.tick();
    }
    expect([source.lastPollMs, source.avgPollMs, source.maxPollMs]).toEqual([20, 20, 30]);
  });

  test("a failed poll counts too", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    const { state, source } = setup();
    state.duration = 70;
    state.failing = true;
    await source.tick();
    expect(source.lastPollMs).toBe(70);
    log.mockRestore();
  });

  test("warns about a slow poll once a minute", async () => {
    const { state, source, warnings } = setup({ slowPollMs: 100 });
    state.duration = 50;
    await source.tick();
    state.duration = 600;
    await source.tick();
    state.clock = 30_000;
    await source.tick();
    expect(warnings).toEqual(["slow poll: 600 ms (limit 100 ms)"]);
    state.clock = 61_000;
    await source.tick();
    expect(warnings).toHaveLength(2);
  });
});
