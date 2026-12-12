/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TActorId, TIssueTopic } from "./contract";

export const DEBOUNCE_MS = 300;
export const MIN_INTERVAL_MS = 1_000;
export const LOCAL_WRITE_HOLD_MS = 4_000;

/** Waits between attempts after a failure (reconnect, board catch-up): 5, 10, 30, 60 s ... */
export const BACKOFF_STEPS_MS = [5_000, 10_000, 30_000, 60_000];
/** A visible tab is being looked at, so it never waits longer than this. A hidden one may wait a minute. */
export const BACKOFF_CAP_VISIBLE_MS = 15_000;
export const BACKOFF_CAP_HIDDEN_MS = 60_000;

/** @param attempt 0 for the first retry */
export const backoffDelay = (attempt: number, isVisible: boolean) =>
  Math.min(
    BACKOFF_STEPS_MS[Math.min(Math.max(attempt, 0), BACKOFF_STEPS_MS.length - 1)],
    isVisible ? BACKOFF_CAP_VISIBLE_MS : BACKOFF_CAP_HIDDEN_MS
  );

export const isTabVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

export type TSyncRequest = {
  issueId: string;
  workspaceId: string;
  projectId: string;
  topics: Iterable<TIssueTopic>;
  actors: Iterable<TActorId>;
};

export type TSyncItem = {
  issueId: string;
  workspaceId: string;
  projectId: string;
  topics: Set<TIssueTopic>;
  actors: Set<TActorId>;
  /** Held back because this tab had just written the work item. */
  deferred: boolean;
  attempts: number;
  queuedAt: number;
  notBefore: number;
};

export type TSchedulerOptions = {
  run: (batch: TSyncItem[]) => Promise<void>;
  lastLocalWriteAt: (issueId: string) => number | undefined;
  isDragging: (issueId: string) => boolean;
};

type TPushOptions = { delayMs?: number; deferred?: boolean; attempts?: number };

/**
 * Collects changed work items and hands them over in batches: debounced, at most one batch per second,
 * never while the card is dragged and not within 4 s of a write by this tab. Nothing is dropped.
 */
export class SyncScheduler {
  private pending = new Map<string, TSyncItem>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastRunAt = -MIN_INTERVAL_MS;
  private isRunning = false;
  private isDisposed = false;

  constructor(private readonly options: TSchedulerOptions) {}

  push(request: TSyncRequest, { delayMs = 0, deferred = false, attempts = 0 }: TPushOptions = {}) {
    if (this.isDisposed) return;
    const now = Date.now();
    const item = this.pending.get(request.issueId) ?? {
      issueId: request.issueId,
      workspaceId: request.workspaceId,
      projectId: request.projectId,
      topics: new Set<TIssueTopic>(),
      actors: new Set<TActorId>(),
      deferred: false,
      attempts: 0,
      queuedAt: now,
      notBefore: 0,
    };
    for (const topic of request.topics) item.topics.add(topic);
    for (const actor of request.actors) item.actors.add(actor);
    item.deferred ||= deferred || this.holdUntil(item.issueId) > now;
    item.attempts = Math.max(item.attempts, attempts);
    item.notBefore = Math.max(item.notBefore, now + delayMs);
    this.pending.set(item.issueId, item);
    this.schedule();
  }

  /** Re-evaluate after something that blocked items ended (a drag). */
  poke() {
    this.schedule();
  }

  dispose() {
    this.isDisposed = true;
    this.pending.clear();
    this.clearTimer();
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private holdUntil(issueId: string) {
    const writtenAt = this.options.lastLocalWriteAt(issueId);
    return writtenAt === undefined ? 0 : writtenAt + LOCAL_WRITE_HOLD_MS;
  }

  private readyAt(item: TSyncItem, now: number) {
    if (this.options.isDragging(item.issueId)) return Number.POSITIVE_INFINITY;
    const holdUntil = this.holdUntil(item.issueId);
    if (holdUntil > now) item.deferred = true;
    return Math.max(item.queuedAt + DEBOUNCE_MS, item.notBefore, holdUntil);
  }

  private schedule() {
    this.clearTimer();
    if (this.isDisposed || this.isRunning) return;
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (const item of this.pending.values()) earliest = Math.min(earliest, this.readyAt(item, now));
    if (earliest === Number.POSITIVE_INFINITY) return;
    const at = Math.max(earliest, this.lastRunAt + MIN_INTERVAL_MS);
    this.timer = setTimeout(() => void this.flush(), Math.max(0, at - now));
  }

  private async flush() {
    this.timer = undefined;
    const now = Date.now();
    const batch = Array.from(this.pending.values()).filter((item) => this.readyAt(item, now) <= now);
    if (batch.length === 0) return this.schedule();

    for (const item of batch) this.pending.delete(item.issueId);
    this.isRunning = true;
    this.lastRunAt = now;
    try {
      await this.options.run(batch);
    } catch (error) {
      console.debug("[realtime] sync failed", error);
    } finally {
      this.isRunning = false;
      this.schedule();
    }
  }
}

/** Debounce plus rate cap for a refresh that has no ids (notifications, board catch-up). */
export const createCoalescer = (run: () => Promise<void> | void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRunAt = -MIN_INTERVAL_MS;
  let isDisposed = false;

  const request = (delayMs = DEBOUNCE_MS) => {
    if (isDisposed || timer !== undefined) return;
    const wait = Math.max(delayMs, lastRunAt + MIN_INTERVAL_MS - Date.now());
    timer = setTimeout(async () => {
      timer = undefined;
      lastRunAt = Date.now();
      try {
        await run();
      } catch (error) {
        console.debug("[realtime] refresh failed", error);
      }
    }, wait);
  };

  const dispose = () => {
    isDisposed = true;
    if (timer !== undefined) clearTimeout(timer);
  };

  return { request, dispose };
};
