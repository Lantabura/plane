/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFileDragState, subscribeFileDrag } from "./drag-state";

// the tests run in node: a bare EventTarget stands in for the window, plain events carry the drag data
const fileDrag = (type: string) =>
  Object.assign(new Event(type), { dataTransfer: { types: ["Files"], items: [{ kind: "file", type: "image/png" }] } });

describe("file drag state", () => {
  let unsubscribe: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
    // the store checks targets with `instanceof Node` and `instanceof Element`
    vi.stubGlobal("Node", EventTarget);
    vi.stubGlobal("Element", EventTarget);
    unsubscribe = subscribeFileDrag(() => {});
  });

  afterEach(() => {
    unsubscribe();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is active from the first dragenter of a file, with what it carries", () => {
    window.dispatchEvent(fileDrag("dragenter"));
    expect(getFileDragState()).toMatchObject({ active: true, kind: "images" });
  });

  it("stays active while the drop is dispatched, so the drop targets are still there to take it", () => {
    window.dispatchEvent(fileDrag("dragenter"));
    window.dispatchEvent(fileDrag("drop"));
    expect(getFileDragState().active).toBe(true);
    vi.runAllTimers();
    expect(getFileDragState().active).toBe(false);
  });

  it("ends at once on dragend", () => {
    window.dispatchEvent(fileDrag("dragenter"));
    window.dispatchEvent(new Event("dragend"));
    expect(getFileDragState().active).toBe(false);
  });
});
