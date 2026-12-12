/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Sets the group counts of the board from the server, without touching the loaded cards. Used when a
// remote change concerned a work item on a page this tab has not loaded, so the counts cannot be patched.
import { runInAction } from "mobx";
import type { TIssuesResponse } from "@plane/types";
import type { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import { mergeCounts } from "./decisions";

export type TCountsStore = Pick<BaseIssuesStore, "groupedIssueCount" | "processIssueResponse">;

export type TCountsResult = "applied" | "outdated";

/**
 * @param fetch the board's own query for one work item per group: the response carries every group's total
 * @returns "outdated" when the counts changed while the request ran (a local or remote patch): nothing is
 * applied and the caller asks again
 */
export const syncGroupCounts = async (input: {
  store: TCountsStore;
  allIssuesKey: string;
  fetch: () => Promise<TIssuesResponse>;
  /** false when the user moved on to another board while the request ran */
  isCurrent?: () => boolean;
}): Promise<TCountsResult> => {
  const { store, allIssuesKey, fetch, isCurrent = () => true } = input;
  const before = JSON.stringify(store.groupedIssueCount);
  const response = await fetch();
  const { groupedIssueCount: fresh } = store.processIssueResponse(response);
  if (typeof fresh[allIssuesKey] !== "number") throw new Error("no counts in the response");
  if (!isCurrent()) return "applied";
  if (JSON.stringify(store.groupedIssueCount) !== before) return "outdated";

  runInAction(() => {
    store.groupedIssueCount = mergeCounts(store.groupedIssueCount, fresh);
  });
  return "applied";
};
