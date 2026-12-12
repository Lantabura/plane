/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, createCoalescer, SyncScheduler } from "./scheduler";
import type { TSyncItem, TSyncRequest } from "./scheduler";

const request = (issueId: string, extra: Partial<TSyncRequest> = {}): TSyncRequest => ({
  issueId,
  workspaceId: "w1",
  projectId: "p1",
  topics: ["props"],
  actors: ["u2"],
  ...extra,
});

const setup = () => {
  const batches: TSyncItem[][] = [];
  const writes = new Map<string, number>();
  const dragging = new Set<string>();
  const run = vi.fn(async (batch: TSyncItem[]) => {
    batches.push(batch);
  });
  const scheduler = new SyncScheduler({
    run,
    lastLocalWriteAt: (id) => writes.get(id),
    isDragging: (id) => dragging.has(id),
  });
  const ids = () => batches.map((batch) => batch.map((item) => item.issueId));
  return { scheduler, batches, writes, dragging, run, ids };
};

describe("SyncScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces and merges topics and actors", async () => {
    const { scheduler, batches, ids } = setup();
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(200);
    scheduler.push(request("a", { topics: ["comments"], actors: [null] }));
    scheduler.push(request("b"));
    await vi.advanceTimersByTimeAsync(99);
    expect(batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    // "b" arrived later and has not finished its own debounce
    expect(ids()).toEqual([["a"]]);
    expect([...batches[0][0].topics]).toEqual(["props", "comments"]);
    expect([...batches[0][0].actors]).toEqual(["u2", null]);
  });

  it("is not starved by a steady stream of events", async () => {
    const { scheduler, batches } = setup();
    const timer = setInterval(() => scheduler.push(request("a")), 100);
    await vi.advanceTimersByTimeAsync(2_000);
    clearInterval(timer);
    expect(batches.length).toBeGreaterThanOrEqual(2);
  });

  it("runs at most one batch per second", async () => {
    const { scheduler, ids } = setup();
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(300);
    scheduler.push(request("b"));
    await vi.advanceTimersByTimeAsync(999);
    expect(ids()).toEqual([["a"]]);
    await vi.advanceTimersByTimeAsync(1);
    expect(ids()).toEqual([["a"], ["b"]]);
  });

  it("holds a work item written by this tab for 4 s without dropping it", async () => {
    const { scheduler, writes, batches, ids } = setup();
    writes.set("a", Date.now() - 1_000);
    scheduler.push(request("a"));
    scheduler.push(request("b"));
    await vi.advanceTimersByTimeAsync(300);
    expect(ids()).toEqual([["b"]]);
    expect(batches[0][0].deferred).toBe(false);
    await vi.advanceTimersByTimeAsync(2_700);
    expect(ids()).toEqual([["b"], ["a"]]);
    expect(batches[1][0].deferred).toBe(true);
  });

  it("extends the hold when this tab writes again while the item waits", async () => {
    const { scheduler, writes, batches } = setup();
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(100);
    writes.set("a", Date.now());
    await vi.advanceTimersByTimeAsync(3_999);
    expect(batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches).toHaveLength(1);
    expect(batches[0][0].deferred).toBe(true);
  });

  it("waits for a drag to end", async () => {
    const { scheduler, dragging, ids } = setup();
    dragging.add("a");
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ids()).toEqual([]);
    dragging.clear();
    scheduler.poke();
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual([["a"]]);
  });

  it("respects a delay and keeps items pushed while a batch is running", async () => {
    const { scheduler, run, ids } = setup();
    let finish: (() => void) | undefined;
    run.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(300);
    scheduler.push(request("b"), { delayMs: 500 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(1);
    finish?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual([["b"]]);
  });

  it("goes on after a failed batch and stops when disposed", async () => {
    const { scheduler, run, ids } = setup();
    run.mockRejectedValueOnce(new Error("api down"));
    scheduler.push(request("a"));
    await vi.advanceTimersByTimeAsync(300);
    scheduler.push(request("b"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ids()).toEqual([["b"]]);
    scheduler.push(request("c"));
    scheduler.dispose();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ids()).toEqual([["b"]]);
  });
});

describe("createCoalescer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("merges requests and caps the rate", async () => {
    const run = vi.fn();
    const coalescer = createCoalescer(run);
    coalescer.request();
    coalescer.request();
    await vi.advanceTimersByTimeAsync(300);
    expect(run).toHaveBeenCalledTimes(1);
    coalescer.request();
    await vi.advanceTimersByTimeAsync(999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("backoffDelay", () => {
  it("climbs 5, 10, 15 s and stays at 15 s while the tab is visible", () => {
    expect([0, 1, 2, 3, 4, 20].map((attempt) => backoffDelay(attempt, true))).toEqual([
      5_000, 10_000, 15_000, 15_000, 15_000, 15_000,
    ]);
  });

  it("climbs 5, 10, 30, 60 s and stays at 60 s while it is hidden", () => {
    expect([0, 1, 2, 3, 4, 20].map((attempt) => backoffDelay(attempt, false))).toEqual([
      5_000, 10_000, 30_000, 60_000, 60_000, 60_000,
    ]);
  });

  it("treats a negative attempt as the first", () => {
    expect(backoffDelay(-1, true)).toBe(5_000);
  });
});
