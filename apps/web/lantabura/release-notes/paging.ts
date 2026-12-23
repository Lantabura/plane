/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Releases in the window at first, and how many more each step adds. */
export const PAGE_SIZE = 5;

/** Distance from the end of the list, in px, at which the next releases are added. */
const NEAR_END = 80;

export const nextCount = (count: number, total: number): number => Math.min(count + PAGE_SIZE, total);

export const isNearEnd = (box: Pick<HTMLElement, "scrollTop" | "clientHeight" | "scrollHeight">): boolean =>
  box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR_END;
