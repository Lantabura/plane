/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeConnection } from "./connection";
import type { TConnectionHandlers, TEventSourceLike } from "./connection";

class FakeSource implements TEventSourceLike {
  readyState = 0;
  isClosed = false;
  private listeners: Record<string, (event: MessageEvent) => void> = {};

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners[type] = listener;
  }
  close() {
    this.isClosed = true;
  }
  emit(type: string, data: object) {
    this.listeners[type]?.({ data: JSON.stringify({ v: 1, ...data }) } as MessageEvent);
  }
  fail(readyState: 0 | 2) {
    this.readyState = readyState;
    this.listeners.error?.({} as MessageEvent);
  }
}

const setup = (isVisible = () => false) => {
  const sources: FakeSource[] = [];
  const handlers = {
    onHello: vi.fn(),
    onIssue: vi.fn(),
    onNotification: vi.fn(),
    onEntity: vi.fn(),
    onCatchUp: vi.fn(),
  } satisfies TConnectionHandlers;
  const connection = new RealtimeConnection(
    handlers,
    () => {
      const source = new FakeSource();
      sources.push(source);
      return source;
    },
    isVisible
  );
  connection.start();
  return { connection, handlers, sources, last: () => sources[sources.length - 1] };
};

describe("RealtimeConnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not catch up on a first connection that works", () => {
    const { handlers, last } = setup();
    last().emit("hello", { me: "u1" });
    expect(handlers.onHello).toHaveBeenCalledOnce();
    expect(handlers.onCatchUp).not.toHaveBeenCalled();
  });

  it("catches up after a native reconnect and on resync", () => {
    const { handlers, sources, last } = setup();
    last().emit("hello", { me: "u1" });
    last().fail(0);
    vi.advanceTimersByTime(120_000);
    expect(sources).toHaveLength(1);
    last().emit("hello", { me: "u1" });
    last().emit("resync", { reason: "gap" });
    expect(handlers.onCatchUp.mock.calls).toEqual([["reconnect"], ["gap"]]);
  });

  it("backs off 5, 10, 30, 60 s in a hidden tab when the server refuses, then starts over", () => {
    const { sources, last, handlers } = setup();
    for (const delay of [5_000, 10_000, 30_000, 60_000, 60_000]) {
      const count = sources.length;
      last().fail(2);
      expect(last().isClosed).toBe(true);
      vi.advanceTimersByTime(delay - 1);
      expect(sources).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(sources).toHaveLength(count + 1);
    }
    // the page may be older than the first successful connection
    last().emit("hello", { me: "u1" });
    expect(handlers.onCatchUp).toHaveBeenCalledOnce();

    const count = sources.length;
    last().fail(2);
    vi.advanceTimersByTime(5_000);
    expect(sources).toHaveLength(count + 1);
  });

  it("never waits more than 15 s while the tab is visible", () => {
    const { sources, last } = setup(() => true);
    for (const delay of [5_000, 10_000, 15_000, 15_000, 15_000]) {
      const count = sources.length;
      last().fail(2);
      vi.advanceTimersByTime(delay - 1);
      expect(sources).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(sources).toHaveLength(count + 1);
    }
  });

  it("applies the cap that fits the tab at the time of each failure", () => {
    let visible = true;
    const { sources, last } = setup(() => visible);
    last().fail(2);
    vi.advanceTimersByTime(5_000);
    last().fail(2);
    vi.advanceTimersByTime(10_000);
    // third failure: 30 s as a hidden tab, 15 s as a visible one
    visible = false;
    const count = sources.length;
    last().fail(2);
    vi.advanceTimersByTime(29_999);
    expect(sources).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(sources).toHaveLength(count + 1);
  });

  it("reconnects at once on request, but only without a live source, and stops for good", () => {
    const { connection, sources, last } = setup();
    connection.reconnectNow();
    expect(sources).toHaveLength(1);
    last().fail(2);
    connection.reconnectNow();
    expect(sources).toHaveLength(2);
    last().fail(2);
    connection.stop();
    connection.reconnectNow();
    vi.advanceTimersByTime(120_000);
    expect(sources).toHaveLength(2);
  });
});
