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
