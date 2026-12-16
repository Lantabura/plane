/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Debounced refetch for one list: at most one request in flight and one trailing behind it, retry with
// backoff when it fails. The same pattern as entity-sync, without keys.

export const PROJECT_DEBOUNCE_MS = 300;
export const PROJECT_RETRY_MS = 2_000;
export const PROJECT_MAX_FAILURES = 3;

export type TRefetchQueueOptions = {
  /** Throws on failure. */
  run: () => Promise<void>;
  debounceMs?: number;
  retryMs?: number;
  maxFailures?: number;
};

export const createRefetchQueue = ({
  run,
  debounceMs = PROJECT_DEBOUNCE_MS,
  retryMs = PROJECT_RETRY_MS,
  maxFailures = PROJECT_MAX_FAILURES,
}: TRefetchQueueOptions) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isRunning = false;
  // asked again while a request was in flight: one more request follows
  let isDirty = false;
  let failures = 0;
  let isDisposed = false;

  const schedule = (delayMs: number) => {
    if (isDisposed || timer !== undefined) return;
    timer = setTimeout(() => void execute(), delayMs);
  };

  const execute = async () => {
    timer = undefined;
    if (isDisposed) return;
    isRunning = true;
    let retryInMs: number | undefined;
    try {
      await run();
      failures = 0;
    } catch (error) {
      console.debug("[realtime] project refetch failed", error);
      failures += 1;
      if (failures < maxFailures) retryInMs = retryMs * failures;
      else failures = 0;
    } finally {
      isRunning = false;
    }

    if (retryInMs !== undefined) schedule(retryInMs);
    else if (isDirty) schedule(debounceMs);
    isDirty = false;
  };

  return {
    request: () => {
      if (isDisposed) return;
      if (isRunning) isDirty = true;
      else schedule(debounceMs);
    },
    dispose: () => {
      isDisposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
};
