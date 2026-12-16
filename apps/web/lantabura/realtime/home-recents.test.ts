/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TActivityEntityData } from "@plane/types";
import { noteVisit, registerRecents, sortRecentsByVisit } from "./home-recents";

const entry = (id: string, visited: string) =>
  ({
    id: `r-${id}`,
    entity_identifier: id,
    entity_name: "issue",
    visited_at: visited,
  }) as unknown as TActivityEntityData;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Recents", () => {
  it("shows the most recently visited first", () => {
    const list = [
      entry("a", "2026-01-01T00:00:00Z"),
      entry("b", "2026-01-03T00:00:00Z"),
      entry("c", "2026-01-02T00:00:00Z"),
    ];
    expect(sortRecentsByVisit(list)?.map((item) => item.entity_identifier)).toEqual(["b", "c", "a"]);
  });

  it("moves an opened work item to the top at once, and asks again for one the list lacks", () => {
    let data = [entry("a", "2026-01-01T00:00:00Z"), entry("b", "2026-01-02T00:00:00Z")];
    const revalidate = vi.fn();
    const unregister = registerRecents({
      workspaceSlug: "acme",
      filter: "all item",
      getData: () => data,
      replace: (next) => {
        data = next;
      },
      revalidate,
    });

    noteVisit("a", "2026-01-05T00:00:00Z");
    expect(sortRecentsByVisit(data)?.[0].entity_identifier).toBe("a");
    expect(revalidate).not.toHaveBeenCalled();

    noteVisit("new");
    vi.advanceTimersByTime(1_500);
    expect(revalidate).toHaveBeenCalledTimes(1);
    unregister();
  });
});
