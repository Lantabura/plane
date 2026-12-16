/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The Recents widget of Home keeps its list in an SWR cache, not in a store. The widget registers what it shows
// here (use-home-recents.ts), so the Home sync can read the list and replace it without a loader.
import type { TActivityEntityData } from "@plane/types";

export type TRecentsHandle = {
  workspaceSlug: string;
  /** The widget's filter: "all item", "issue", "page" or "project". */
  filter: string;
  /** undefined until the first load has finished */
  getData: () => TActivityEntityData[] | undefined;
  /** The new list, written to the cache without asking the server again. */
  replace: (data: TActivityEntityData[]) => void;
  /** Asks the server again (the cached list stays on screen meanwhile). */
  revalidate: () => void;
};

const handles = new Set<TRecentsHandle>();

/** @returns the function that takes the widget out again */
export const registerRecents = (handle: TRecentsHandle) => {
  handles.add(handle);
  return () => {
    handles.delete(handle);
  };
};

export const getRegisteredRecents = (): TRecentsHandle[] => [...handles];

/**
 * Most recently visited first. The server orders by the first visit (`created_at`), so a work item opened
 * again stayed where it was.
 */
export const sortRecentsByVisit = <T extends { visited_at?: string | null }>(recents: readonly T[] | undefined) =>
  recents ? [...recents].sort((a, b) => Date.parse(b.visited_at ?? "") - Date.parse(a.visited_at ?? "") || 0) : recents;

// the visit is recorded by a background task of the API: ask for the list once it has run
const VISIT_RECORDED_MS = 1_500;

/**
 * This user opened a work item: it moves to the top of Recents at once. A work item not in a list yet comes
 * with the list fetched again after the visit is recorded.
 */
export const noteVisit = (issueId: string, now = new Date().toISOString()) => {
  let missing = false;
  for (const handle of handles) {
    const data = handle.getData();
    if (!data) continue;
    if (!data.some((entry) => entry.entity_identifier === issueId)) {
      missing = true;
      continue;
    }
    handle.replace(data.map((entry) => (entry.entity_identifier === issueId ? { ...entry, visited_at: now } : entry)));
  }
  if (missing) setTimeout(() => handles.forEach((handle) => handle.revalidate()), VISIT_RECORDED_MS);
};

/** The visit of a work item that was just created: the server records it when the work item is read once. */
export const recordCreatedVisit = async (workspaceSlug: string, projectId: string, issueId: string) => {
  try {
    const { IssueService } = await import("@/services/issue");
    await new IssueService().retrieve(workspaceSlug, projectId, issueId);
    setTimeout(() => handles.forEach((handle) => handle.revalidate()), VISIT_RECORDED_MS);
  } catch (error) {
    console.debug("[realtime] visit of a new work item not recorded", error);
  }
};
