/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import type { TIssuesResponse } from "@plane/types";
import { syncGroupCounts } from "./counts-sync";
import type { TCountsStore } from "./counts-sync";

const makeStore = (counts: Record<string, number>) => {
  const store = {
    groupedIssueCount: counts,
    // same shape as BaseIssuesStore.processIssueResponse, for a response grouped by state
    processIssueResponse: (response: { total_count: number; results: Record<string, { total_results: number }> }) => ({
      issueList: [],
      groupedIssues: {},
      groupedIssueCount: {
        all: response.total_count,
        ...Object.fromEntries(Object.entries(response.results ?? {}).map(([key, value]) => [key, value.total_results])),
      },
    }),
  };
  return store as unknown as TCountsStore & { groupedIssueCount: Record<string, number> };
};

const response = (total: number, groups: Record<string, number>) =>
  ({
    total_count: total,
    results: Object.fromEntries(
      Object.entries(groups).map(([key, count]) => [key, { total_results: count, results: [] }])
    ),
  }) as unknown as TIssuesResponse;

describe("syncGroupCounts", () => {
  it("takes the server counts and zeroes a group that has no work items left", async () => {
    const store = makeStore({ all: 50, todo: 40, done: 10 });
    const result = await syncGroupCounts({
      store,
      allIssuesKey: "all",
      fetch: async () => response(49, { todo: 41, qa: 8 }),
    });
    expect(result).toBe("applied");
    expect(store.groupedIssueCount).toEqual({ all: 49, todo: 41, done: 0, qa: 8 });
  });

  it("applies nothing when the counts changed while the request ran", async () => {
    const store = makeStore({ all: 50, todo: 40 });
    const result = await syncGroupCounts({
      store,
      allIssuesKey: "all",
      fetch: async () => {
        store.groupedIssueCount = { all: 51, todo: 41 };
        return response(50, { todo: 40 });
      },
    });
    expect(result).toBe("outdated");
    expect(store.groupedIssueCount).toEqual({ all: 51, todo: 41 });
  });

  it("applies nothing after the user left the board", async () => {
    const store = makeStore({ all: 50 });
    await syncGroupCounts({ store, allIssuesKey: "all", fetch: async () => response(1, {}), isCurrent: () => false });
    expect(store.groupedIssueCount).toEqual({ all: 50 });
  });

  it("rejects a response without counts, rather than zeroing the board", async () => {
    const store = makeStore({ all: 50, todo: 40 });
    await expect(
      syncGroupCounts({ store, allIssuesKey: "all", fetch: async () => ({}) as unknown as TIssuesResponse })
    ).rejects.toThrow();
    expect(store.groupedIssueCount).toEqual({ all: 50, todo: 40 });
  });
});
