/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { isNearEnd, nextCount, PAGE_SIZE } from "./paging";

describe("release notes paging", () => {
  it("starts with five and never goes past the last release", () => {
    expect(PAGE_SIZE).toBe(5);
    expect(nextCount(5, 12)).toBe(10);
    expect(nextCount(10, 12)).toBe(12);
    expect(nextCount(5, 3)).toBe(3);
  });

  it("is near the end only close to the bottom", () => {
    expect(isNearEnd({ scrollTop: 0, clientHeight: 500, scrollHeight: 900 })).toBe(false);
    expect(isNearEnd({ scrollTop: 320, clientHeight: 500, scrollHeight: 900 })).toBe(true);
    expect(isNearEnd({ scrollTop: 400.5, clientHeight: 500, scrollHeight: 900 })).toBe(true);
  });
});
