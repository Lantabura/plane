/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Debounced refetch per key (a view list of the workspace or of one project): one request in flight and
// one trailing request behind it, retried with a growing wait after a failure.
export const REFETCH_DEBOUNCE_MS = 300;
const RETRY_MS = 2_000;
const MAX_FAILURES = 3;

type TKeyState = {
  timer: ReturnType<typeof setTimeout> | undefined;
  isRunning: boolean;
  /** asked again while a request was in flight: one more request follows */
  isDirty: boolean;
  failures: number;
};

export const createKeyedRefetch = (run: (key: string) => Promise<void>, debounceMs = REFETCH_DEBOUNCE_MS) => {
  const states = new Map<string, TKeyState>();
  let isDisposed = false;

  const stateOf = (key: string) => {
    let state = states.get(key);
    if (!state) {
      state = { timer: undefined, isRunning: false, isDirty: false, failures: 0 };
      states.set(key, state);
    }
    return state;
  };

  const schedule = (key: string, delayMs = debounceMs) => {
    if (isDisposed) return;
    const state = stateOf(key);
    if (state.isRunning) {
      state.isDirty = true;
      return;
    }
    if (state.timer !== undefined) return;
    state.timer = setTimeout(() => void execute(key), delayMs);
  };

  const execute = async (key: string) => {
    const state = stateOf(key);
    state.timer = undefined;
    state.isRunning = true;
    let retryMs: number | undefined;
    try {
      await run(key);
      state.failures = 0;
    } catch (error) {
      console.debug("[realtime] view refetch failed", key, error);
      state.failures += 1;
      if (state.failures < MAX_FAILURES) retryMs = RETRY_MS * state.failures;
      else state.failures = 0;
    } finally {
      state.isRunning = false;
    }

    if (retryMs !== undefined) schedule(key, retryMs);
    else if (state.isDirty) schedule(key);
    state.isDirty = false;
  };

  return {
    request: (key: string) => schedule(key),
    dispose: () => {
      isDisposed = true;
      for (const state of states.values()) if (state.timer !== undefined) clearTimeout(state.timer);
      states.clear();
    },
  };
};
