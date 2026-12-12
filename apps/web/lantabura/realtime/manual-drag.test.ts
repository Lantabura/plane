/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { isAnyManualDrag, isManuallyDragging, onManualDragEnd, setManualDrag } from "./manual-drag";

describe("manual drags", () => {
  it("holds a work item while its bar is dragged and tells the scheduler when it is dropped", () => {
    const ended = vi.fn();
    const stop = onManualDragEnd(ended);

    setManualDrag("a", true);
    expect(isManuallyDragging("a")).toBe(true);
    expect(isManuallyDragging("b")).toBe(false);
    expect(isAnyManualDrag()).toBe(true);
    expect(ended).not.toHaveBeenCalled();

    setManualDrag("a", false);
    expect(isManuallyDragging("a")).toBe(false);
    expect(isAnyManualDrag()).toBe(false);
    expect(ended).toHaveBeenCalledOnce();

    // a drag that never started is no end
    setManualDrag("a", false);
    expect(ended).toHaveBeenCalledOnce();

    stop();
    setManualDrag("a", true);
    setManualDrag("a", false);
    expect(ended).toHaveBeenCalledOnce();
  });
});
