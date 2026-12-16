/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2, Home: the Recents widget shows work items and projects as they were when the list was fetched.
// A work item event for one of them, or a project event, fetches the list again and swaps it in, without a
// loader (a loader unmounts the widgets, which is what broke Home in lb.4). Stickies and quick links are not
// synced. Pure: the widget and the service sit behind `THomeDeps`.
import type { TEntityEvent, TIssueEvent } from "./contract";
import { createRefetchQueue } from "./project-fetch-queue";
import type { TSyncModule } from "./sync-module";

/** One Recents list on screen. */
export type THomeList = {
  /** Same for the same widget filter. */
  key: string;
  /** false while the first load runs: that load brings the current state anyway */
  isReady: boolean;
  /** work items in the list */
  issueIds: ReadonlySet<string>;
  /** projects in the list, and the projects of its work items */
  projectIds: ReadonlySet<string>;
};

export type THomeSyncDeps = {
  debounceMs?: number;
  retryMs?: number;
  getWorkspace: () => { id: string; slug: string } | undefined;
  /** What is on screen; empty when Home is not open. */
  getLists: () => THomeList[];
  /** Throws on failure. */
  fetchList: (workspaceSlug: string, key: string) => Promise<unknown>;
  /** @returns false when the list is gone meanwhile */
  replaceList: (key: string, data: unknown) => boolean;
};

/** Lists that hold one of the work items. */
export const listsWithIssues = (lists: readonly THomeList[], issueIds: ReadonlySet<string>) =>
  lists.filter((list) => [...issueIds].some((id) => list.issueIds.has(id)));

/** Lists that hold one of the projects; no ids means any project. */
export const listsWithProjects = (lists: readonly THomeList[], projectIds: readonly string[]) =>
  lists.filter((list) =>
    projectIds.length === 0 ? list.projectIds.size > 0 : projectIds.some((id) => list.projectIds.has(id))
  );

export const createHomeSyncCore = (deps: THomeSyncDeps): TSyncModule => {
  // list keys that are to be fetched again
  const pending = new Set<string>();

  const refresh = async () => {
    const workspace = deps.getWorkspace();
    const keys = [...pending];
    pending.clear();
    if (!workspace) return;

    let failure: unknown;
    for (const key of keys) {
      const list = deps.getLists().find((entry) => entry.key === key);
      // the widget is gone (Home was left or the filter changed): its next load is fresh
      if (!list) continue;
      if (!list.isReady) {
        pending.add(key);
        failure = new Error("recents are still loading");
        continue;
      }
      try {
        // oxlint-disable-next-line no-await-in-loop -- one request at a time, normally there is one list
        const data = await deps.fetchList(workspace.slug, key);
        // moved on to another workspace while the request ran
        if (deps.getWorkspace()?.id === workspace.id) deps.replaceList(key, data);
      } catch (error) {
        pending.add(key);
        failure = error;
      }
    }
    // the queue retries with a growing wait
    if (failure) throw failure;
  };

  const queue = createRefetchQueue({ run: refresh, debounceMs: deps.debounceMs, retryMs: deps.retryMs });

  const request = (lists: readonly THomeList[]) => {
    if (lists.length === 0) return;
    for (const list of lists) pending.add(list.key);
    queue.request();
  };

  return {
    onIssue: (event: TIssueEvent) => {
      if (event.w !== deps.getWorkspace()?.id) return;
      const lists = deps.getLists();
      if (lists.length === 0) return;
      // `props` is everything a row shows: name, state, priority, assignees, delete, archive
      const changed = new Set(event.items.filter((item) => item.t.includes("props")).map((item) => item.i));
      if (changed.size > 0) request(listsWithIssues(lists, changed));
    },

    onEntity: (event: TEntityEvent) => {
      if (event.e !== "project") return false;
      if (event.w === deps.getWorkspace()?.id) request(listsWithProjects(deps.getLists(), event.ids));
      return true;
    },

    catchUp: () => request(deps.getLists()),

    dispose: () => {
      pending.clear();
      queue.dispose();
    },
  };
};
