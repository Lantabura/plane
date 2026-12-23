/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { SEEN_KEY, createSeenState } from "./seen";

const memory = (stored?: string) => {
  const values = new Map(stored === undefined ? [] : [[SEEN_KEY, stored]]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

describe("seen release notes", () => {
  it("shows the dot on the first visit, until the window opens", () => {
    const storage = memory();
    const state = createSeenState(() => storage, "lb.8");
    const listener = vi.fn();
    state.subscribe(listener);
    expect(state.hasUnseen()).toBe(true);

    state.markSeen();
    expect(state.hasUnseen()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.getItem(SEEN_KEY)).toBe("lb.8");
    expect(createSeenState(() => storage, "lb.8").hasUnseen()).toBe(false);
  });

  it("shows the dot again for a newer release, not for an older one", () => {
    const storage = memory("lb.8");
    expect(createSeenState(() => storage, "lb.8.1").hasUnseen()).toBe(true);
    expect(createSeenState(() => storage, "lb.7.1").hasUnseen()).toBe(false);
  });

  it("takes rubbish as not seen and replaces it", () => {
    const storage = memory('{"a":');
    const state = createSeenState(() => storage, "lb.8");
    expect(state.hasUnseen()).toBe(true);
    state.markSeen();
    expect(storage.getItem(SEEN_KEY)).toBe("lb.8");
  });

  it("works without storage", () => {
    const state = createSeenState(() => {
      throw new DOMException("blocked", "SecurityError");
    }, "lb.8");
    expect(state.hasUnseen()).toBe(true);
    state.markSeen();
    expect(state.hasUnseen()).toBe(false);
  });

  it("stops telling a listener that left", () => {
    const state = createSeenState(() => memory(), "lb.8");
    const listener = vi.fn();
    state.subscribe(listener)();
    state.markSeen();
    expect(listener).not.toHaveBeenCalled();
  });

  it("has no dot without release notes", () => {
    expect(createSeenState(() => memory(), "").hasUnseen()).toBe(false);
  });
});
