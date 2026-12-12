/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Duration of the last polls, for /health and the slow poll warning. */
export class PollStats {
  private readonly window: number[] = [];
  private readonly windowSize: number;
  private total = 0;
  last = 0;
  max = 0;
  count = 0;

  constructor(windowSize = 100) {
    this.windowSize = windowSize;
  }

  record(ms: number): void {
    const value = Math.max(0, ms);
    this.last = value;
    if (value > this.max) this.max = value;
    this.count++;
    this.window.push(value);
    this.total += value;
    if (this.window.length > this.windowSize) this.total -= this.window.shift() ?? 0;
  }

  /** Average over the last `windowSize` polls. */
  get average(): number {
    return this.window.length ? this.total / this.window.length : 0;
  }
}

/** Calls `warn` for a slow poll, at most once per `everyMs`. */
export class SlowPollWarning {
  private lastWarnAt = -Infinity;

  constructor(
    private readonly thresholdMs: number,
    private readonly warn: (message: string) => void,
    private readonly clock: () => number = Date.now,
    private readonly everyMs = 60_000
  ) {}

  check(durationMs: number): void {
    if (durationMs <= this.thresholdMs) return;
    const now = this.clock();
    if (now - this.lastWarnAt < this.everyMs) return;
    this.lastWarnAt = now;
    this.warn(`slow poll: ${Math.round(durationMs)} ms (limit ${this.thresholdMs} ms)`);
  }
}
