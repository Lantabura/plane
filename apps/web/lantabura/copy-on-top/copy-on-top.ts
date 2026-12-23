/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A work item made with "Make a copy" goes to the top of its list or column, whatever the list is sorted by.
//
// - Sorted by hand: the copy gets the lowest `sort_order` of the project, as if it was dragged to the top. That is
//   saved, so everybody sees it there and it can be dragged away again.
// - Any other sorting follows from the work item itself (priority, dates, ...), so the server cannot put the copy first.
//   This tab keeps it first until the page is loaded again. When the list is fetched again and the copy is not on the
//   first page of the server, the realtime engine adds it (`missingCopies`).
import { set } from "lodash-es";
import { runInAction } from "mobx";
import type { TIssue, TIssueOrderByOptions, TIssuesResponse } from "@plane/types";
import { findPaths } from "../realtime/decisions";

/** the distance upstream uses when a card is dragged to the top (issue-layouts/utils.tsx) */
const SORT_ORDER_STEP = 10000;

/** the copies made in this tab, the newest first */
let copies: string[] = [];

export const resetCopies = () => {
  copies = [];
};

/** Called with every sorted list of work item ids. */
export const putCopiesFirst = (issueIds: string[], orderBy: TIssueOrderByOptions | undefined): string[] => {
  if (copies.length === 0 || orderBy === "sort_order") return issueIds;
  const first = copies.filter((id) => issueIds.includes(id));
  return first.length === 0 ? issueIds : [...first, ...issueIds.filter((id) => !first.includes(id))];
};

/** The copies that a freshly loaded board does not hold: on a later page, or no longer a match of its filters. */
export const missingCopies = (groupedIssueIds: object | undefined): string[] =>
  groupedIssueIds ? copies.filter((id) => findPaths(groupedIssueIds, id).length === 0) : [];

type TListStore = {
  groupedIssueIds: object | undefined;
  orderBy: TIssueOrderByOptions | undefined;
  issuesSortWithOrderBy: (issueIds: string[], key: TIssueOrderByOptions | undefined) => string[];
};

type TPlaceCopy = {
  copy: TIssue;
  /** the work item store of the open list; `orderBy` is missing in the store interfaces */
  store: object;
  /** the first page of the project's work items, sorted by `sort_order`, with one result */
  fetchLowest: () => Promise<TIssuesResponse>;
  saveSortOrder: (sortOrder: number) => Promise<unknown>;
};

export const placeCopyOnTop = async ({ copy, store, fetchLowest, saveSortOrder }: TPlaceCopy) => {
  copies = [copy.id, ...copies.filter((id) => id !== copy.id)];
  const { groupedIssueIds, orderBy, issuesSortWithOrderBy } = store as Partial<TListStore>;
  if (groupedIssueIds && issuesSortWithOrderBy) {
    runInAction(() => {
      for (const path of findPaths(groupedIssueIds, copy.id)) {
        const issueIds = path.reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], groupedIssueIds);
        set(groupedIssueIds, path, issuesSortWithOrderBy(issueIds as string[], orderBy));
      }
    });
  }

  try {
    const { results } = await fetchLowest();
    const lowest = Array.isArray(results) ? (results[0] as TIssue | undefined) : undefined;
    if (lowest && lowest.id !== copy.id) await saveSortOrder(lowest.sort_order - SORT_ORDER_STEP);
  } catch (error) {
    // the copy itself is made; only its place in the manual order is not
    console.error("The copy could not be moved to the top", error);
  }
};
