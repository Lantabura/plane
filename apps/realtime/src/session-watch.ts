/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Authenticate } from "./auth";

export type Scheduler = (run: () => void, ms: number) => () => void;

const noop = () => {};

export const defaultScheduler: Scheduler = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export type SessionWatchOptions = {
  authenticate: Authenticate;
  cookie: string | null;
  host: string | null;
  userId: string;
  /** Time between two checks of one stream. */
  intervalMs: number;
  /** Each wait is `intervalMs` times a random factor in `1 ± jitter`, so streams do not check together. */
  jitter?: number;
  random?: () => number;
  schedule?: Scheduler;
  /** The session is gone: close the stream. */
  onInvalid: () => void;
};

/**
 * Asks Plane again whether a stream's session cookie is still valid. Only a clear answer closes the
 * stream: when the API cannot be reached or fails, the stream stays open and the next check tries
 * again. Returns the function that stops the watch.
 */
export function watchSession(options: SessionWatchOptions): () => void {
  const { authenticate, cookie, host, userId, intervalMs, onInvalid } = options;
  const jitter = options.jitter ?? 0.2;
  const random = options.random ?? Math.random;
  const schedule = options.schedule ?? defaultScheduler;
  let stopped = false;
  let cancel = noop;

  const arm = () => {
    const wait = Math.round(intervalMs * (1 + (random() * 2 - 1) * jitter));
    cancel = schedule(() => void recheck(), wait);
  };

  async function recheck(): Promise<void> {
    try {
      const current = await authenticate(cookie, host);
      if (stopped) return;
      if (current !== userId) {
        stopped = true;
        onInvalid();
        return;
      }
    } catch (error) {
      if (stopped) return;
      console.error("session recheck failed, keeping the stream:", error);
    }
    arm();
  }

  arm();
  return () => {
    stopped = true;
    cancel();
  };
}
