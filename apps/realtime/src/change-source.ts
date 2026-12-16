/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- polls run one after another */

import { ChecksumWatcher, type ChecksumReader } from "./checksum-watch";
import { memberChecksums, type MemberReader } from "./member-watch";
import { PollStats, SlowPollWarning } from "./poll-stats";
import type { ChangeRow } from "./types";

/** Where changes come from. Replace the implementation (for example with CDC) without touching events. */
export interface ChangeSource {
  /**
   * `onBatch` gets each change once. `onGap` is called when changes may have been missed, before
   * the next batch.
   */
  start(onBatch: (rows: ChangeRow[]) => void | Promise<void>, onGap?: (reason: string) => void): void;
}

export interface ChangeReader {
  /** Database time in microseconds since the epoch. */
  now(): Promise<bigint>;
  /** Rows changed after `sinceUs`. */
  changesSince(sinceUs: bigint): Promise<ChangeRow[]>;
}

/**
 * A row committed late can carry a timestamp older than the newest one already seen, so every
 * poll looks back by the overlap and drops the rows it has already reported.
 */
export class Watermark {
  private mark: bigint;
  private readonly overlapUs: bigint;
  private readonly seen = new Map<string, bigint>();

  constructor(startUs: bigint, overlapUs: bigint) {
    this.mark = startUs;
    this.overlapUs = overlapUs;
  }

  get since(): bigint {
    return this.mark - this.overlapUs;
  }

  get remembered(): number {
    return this.seen.size;
  }

  /** Returns the rows not reported before and moves the mark, never past the database time. */
  accept(rows: readonly ChangeRow[], nowUs: bigint): ChangeRow[] {
    const fresh: ChangeRow[] = [];
    for (const row of rows) {
      const key = `${row.table}:${row.id}:${row.ts}`;
      if (this.seen.has(key)) continue;
      this.seen.set(key, row.ts);
      fresh.push(row);
      const capped = row.ts > nowUs ? nowUs : row.ts;
      if (capped > this.mark) this.mark = capped;
    }
    // Forget only what the next query can no longer return. Forgetting by age would report the
    // newest rows again on a quiet database, where the mark does not move.
    for (const [key, ts] of this.seen) if (ts <= this.since) this.seen.delete(key);
    return fresh;
  }
}

export type PollingOptions = {
  pollMs: number;
  overlapMs?: number;
  timeoutMs?: number;
  clock?: () => number;
  /** Monotonic milliseconds, used to time polls. */
  timer?: () => number;
  /** Compares membership checksums on every Nth poll. Without it, only `updated_at` is polled. */
  members?: MemberReader;
  memberCheckEvery?: number;
  /** More checksums (estimate points, default states), on every poll like the members. */
  checksums?: ChecksumReader[];
  /** A poll slower than this logs a warning, at most once a minute. */
  slowPollMs?: number;
  warn?: (message: string) => void;
};

export class PollingChangeSource implements ChangeSource {
  lastPollOk = 0;
  lastPollError = "";
  readonly stats = new PollStats();

  private readonly reader: ChangeReader;
  private readonly pollMs: number;
  private readonly overlapMs: number;
  private readonly timeoutMs: number;
  private readonly clock: () => number;
  private readonly timer: () => number;
  private readonly slow: SlowPollWarning;
  private readonly watchers: ChecksumWatcher[];
  private watermark: Watermark | null = null;
  private healthyAt: number;
  private onBatch: (rows: ChangeRow[]) => void | Promise<void> = () => {};
  private onGap: (reason: string) => void = () => {};

  constructor(reader: ChangeReader, options: PollingOptions) {
    this.reader = reader;
    this.pollMs = options.pollMs;
    this.overlapMs = options.overlapMs ?? 5000;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.clock = options.clock ?? Date.now;
    this.timer = options.timer ?? (() => performance.now());
    this.slow = new SlowPollWarning(options.slowPollMs ?? 500, options.warn ?? console.warn, this.clock);
    this.watchers = [
      ...(options.members ? [new ChecksumWatcher(memberChecksums(options.members), options.memberCheckEvery)] : []),
      ...(options.checksums ?? []).map((checksums) => new ChecksumWatcher(checksums, options.memberCheckEvery)),
    ];
    this.healthyAt = this.clock();
  }

  start(onBatch: (rows: ChangeRow[]) => void | Promise<void>, onGap?: (reason: string) => void): void {
    this.listen(onBatch, onGap);
    void this.loop();
  }

  listen(onBatch: (rows: ChangeRow[]) => void | Promise<void>, onGap?: (reason: string) => void): void {
    this.onBatch = onBatch;
    if (onGap) this.onGap = onGap;
  }

  private async loop(): Promise<never> {
    for (;;) {
      await this.tick();
      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
    }
  }

  /** Milliseconds, to a tenth. */
  get lastPollMs(): number {
    return round(this.stats.last);
  }

  get avgPollMs(): number {
    return round(this.stats.average);
  }

  get maxPollMs(): number {
    return round(this.stats.max);
  }

  /** One poll, timed. Never throws. */
  async tick(): Promise<void> {
    const startedAt = this.timer();
    try {
      await this.poll();
    } finally {
      const duration = this.timer() - startedAt;
      this.stats.record(duration);
      this.slow.check(duration);
    }
  }

  private async poll(): Promise<void> {
    let fresh: ChangeRow[];
    try {
      fresh = await withTimeout(this.read(), this.timeoutMs);
    } catch (error) {
      const message = String(error);
      // Log once per distinct failure, not every poll of an outage.
      if (message !== this.lastPollError) console.log("poll failed:", error);
      this.lastPollError = message;
      return;
    }

    const now = this.clock();
    if (this.lastPollError) {
      console.log("poll recovered");
      if (now - this.healthyAt > this.overlapMs) this.onGap("database unavailable");
    }
    this.healthyAt = now;
    this.lastPollOk = now;
    this.lastPollError = "";

    if (!fresh.length) return;
    try {
      await this.onBatch(fresh);
    } catch (error) {
      console.error("delivery failed:", error);
      this.onGap("delivery failed");
    }
  }

  private async read(): Promise<ChangeRow[]> {
    const nowUs = await this.reader.now();
    this.watermark ??= new Watermark(nowUs, BigInt(this.overlapMs) * 1000n);
    const rows = await this.reader.changesSince(this.watermark.since);
    const fresh = this.watermark.accept(rows, nowUs);
    // Checksum rows go in the same batch, so they share the entity event of the timestamp path.
    for (const watcher of this.watchers) fresh.push(...(await watcher.check(nowUs)));
    return fresh;
  }
}

const round = (ms: number) => Math.round(ms * 10) / 10;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
