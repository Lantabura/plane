/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3: keeps the lists outside the project board current: Your Work (profile tabs), the open workspace view and
// the view lists. Like the board it asks the server for the changed work items only (one request per project)
// and patches the list in place, so scroll position and loaded pages stay. All store and DOM access sits
// behind `TPageEnv` (page-lists.ts), which keeps this file unit testable.
import type { TIssue } from "@plane/types";
import type { TBoardChange } from "./board-sync";
import type { TActorId, TEntityEvent, TIssueEvent } from "./contract";
import { chunk } from "./decisions";
import { collectCatchUpIds, countIds, groupByProject, hasListTopic, MAX_CATCH_UP_IDS } from "./page-decisions";
import type { TListParams } from "./page-decisions";
import { createKeyedRefetch } from "./page-refetch";
import { localWrites } from "./local-writes";
import { parseRoute } from "./route";
import type { TRealtimeRoute } from "./route";
import { backoffDelay, createCoalescer, isTabVisible, LOCAL_WRITE_HOLD_MS, SyncScheduler } from "./scheduler";
import type { TSyncItem } from "./scheduler";

export type TPageSync = {
  /** @returns true when the event was handled here */
  onEntity: (event: TEntityEvent) => boolean;
  onIssue: (event: TIssueEvent) => void;
  /** After missed events. */
  catchUp: () => void;
  dispose: () => void;
};

/** The work item list on screen, behind the store that holds it. */
export type TPageList = {
  /** Changes with the route, the profile tab or the view: an answer for another key is dropped. */
  key: string;
  /** Loading, or nothing loaded yet: the load brings the current state anyway. */
  isBusy: () => boolean;
  /** The page's own query reduced to what the per-project endpoint takes; undefined until the filters are loaded. */
  getParams: () => TListParams | undefined;
  getLoadedIssues: () => { id: string; projectId: string }[];
  /** Patches the list; a change without a result is gone from it. @returns true when its counts may be off */
  apply: (changes: TBoardChange[], results: TIssue[]) => boolean;
  refreshCounts: () => Promise<"applied" | "outdated">;
  /** Refetch with the existing pagination. It clears the list while it loads, so only for what cannot be patched. */
  reload: () => Promise<void>;
};

export type TPageEnv = {
  getPathname: () => string;
  getWorkspace: () => { id: string; slug: string } | undefined;
  /** undefined: the route is no list this module syncs */
  getList: (route: TRealtimeRoute) => TPageList | undefined;
  /** the projects this user is a member of */
  getProjectIds: () => string[];
  fetchIssues: (workspaceSlug: string, projectId: string, ids: string[], params: TListParams) => Promise<TIssue[]>;
  changedSince: (workspaceSlug: string, projectId: string, since: Date) => Promise<string[]>;
  getOpenIssueIds: (route: TRealtimeRoute) => ReadonlySet<string>;
  getIssueName: (issueId: string) => string | undefined;
  watchDrag: (onDragEnd: () => void) => {
    isDragging: (issueId: string) => boolean;
    isAnyDragging: () => boolean;
    dispose: () => void;
  };
  watchTitleInput: () => { isBusy: () => boolean; dispose: () => void };
  views: {
    /** this tab has the workspace's view list (or shows a page that needs it) */
    isWorkspaceListLoaded: (route: TRealtimeRoute) => boolean;
    /**
     * Fetches the list again and drops what is gone; shows the open view as it is now when it changed.
     * @param actors who changed the views, to name them when the open view keeps the user's unsaved changes
     */
    refetchWorkspaceViews: (
      workspaceSlug: string,
      workspaceId: string,
      openViewId: string | undefined,
      actors: readonly TActorId[]
    ) => Promise<void>;
    /** the project's view list is loaded, or one of its views is open */
    isProjectListLoaded: (projectId: string, route: TRealtimeRoute) => boolean;
    loadedProjectIds: () => string[];
    refetchProjectViews: (
      workspaceSlug: string,
      projectId: string,
      openViewId: string | undefined,
      actors: readonly TActorId[]
    ) => Promise<void>;
  };
  /** Each work item the list now holds as the server has it: the safety net for unknown states or labels. */
  onApplied?: (issue: TIssue) => void;
  localWrites?: Pick<typeof localWrites, "lastWriteAt" | "latestWriteAt">;
  now?: () => number;
};

// ids per request, which keeps the query string short
const IDS_PER_REQUEST = 50;
// overlap for the catch-up query, so that a small clock difference between services loses nothing
const CATCH_UP_MARGIN_MS = 60_000;
const MAX_ATTEMPTS = 3;
const MAX_COUNT_ATTEMPTS = 3;
const RETRY_MS = 1_000;
const TITLE_RETRY_MS = 2_000;
const WORKSPACE_VIEWS_KEY = "views:workspace";
const PROJECT_VIEWS_KEY = "views:project:";

export const createPageSyncCore = (env: TPageEnv): TPageSync => {
  const writes = env.localWrites ?? localWrites;
  const now = env.now ?? Date.now;
  // when this module last heard from the stream: what happened after is what a gap may have lost
  let lastSeenAt = now();
  let missedSince: number | undefined;
  let gaps = 0;
  let catchUpFailures = 0;
  let countAttempts = 0;
  let isDisposed = false;

  const currentRoute = () => parseRoute(env.getPathname());
  const currentList = () => env.getList(currentRoute());

  const retry = (item: TSyncItem) => {
    if (item.attempts >= MAX_ATTEMPTS) return;
    scheduler.push(item, { delayMs: RETRY_MS, attempts: item.attempts + 1, deferred: item.deferred });
  };

  const isFresh = (item: TSyncItem, since: number) => {
    const writtenAt = writes.lastWriteAt(item.issueId);
    if (writtenAt === undefined || writtenAt < since) return true;
    // the response may not contain that write yet; the scheduler holds the item back for 4 s
    scheduler.push(item, { deferred: true });
    return false;
  };

  /** The title the user is typing in the open work item stays, whatever the server says. */
  const protectTitle = (item: TSyncItem, server: TIssue) => {
    const current = env.getIssueName(item.issueId);
    if (current === undefined || current === server.name || !titleInput.isBusy()) return server;
    if (!env.getOpenIssueIds(currentRoute()).has(item.issueId)) return server;
    scheduler.push({ ...item, topics: ["props"] }, { delayMs: TITLE_RETRY_MS, deferred: item.deferred });
    return { ...server, name: current };
  };

  /** @throws when the request fails, or the list needs more than it has */
  const syncPart = async (workspaceSlug: string, list: TPageList, projectId: string, part: TSyncItem[]) => {
    const params = list.getParams();
    if (!params) throw new Error("filters not loaded");
    const signature = JSON.stringify(params);
    const since = now();
    const results = await env.fetchIssues(
      workspaceSlug,
      projectId,
      part.map((item) => item.issueId),
      params
    );

    // The user moved on, or changed a filter: the answer belongs to another query. A loading list brings
    // the current state anyway.
    const nowList = currentList();
    if (isDisposed || nowList?.key !== list.key || nowList.isBusy()) return;
    if (JSON.stringify(nowList.getParams()) !== signature) return part.forEach(retry);

    const fresh = part.filter((item) => isFresh(item, since));
    const itemById = new Map(fresh.map((item) => [item.issueId, item]));
    const issues = results.map((issue) => {
      const item = itemById.get(issue.id);
      return item ? protectTitle(item, issue) : issue;
    });
    const changes = fresh.map(
      (item): TBoardChange => ({ issueId: item.issueId, actors: item.actors, deferred: item.deferred })
    );
    if (nowList.apply(changes, issues)) countRefresh.request();
    if (env.onApplied) for (const issue of issues) env.onApplied(issue);
  };

  const run = async (batch: TSyncItem[]) => {
    const workspace = env.getWorkspace();
    const list = currentList();
    if (!workspace || !list) return;
    const items = batch.filter((item) => item.workspaceId === workspace.id && hasListTopic(item.topics));
    if (items.length === 0) return;
    if (list.isBusy() || !list.getParams()) {
      items.forEach(retry);
      return;
    }

    for (const group of groupByProject(items).values()) {
      for (const part of chunk(group, IDS_PER_REQUEST)) {
        try {
          // oxlint-disable-next-line no-await-in-loop -- one request at a time
          await syncPart(workspace.slug, list, part[0].projectId, part);
        } catch (error) {
          console.debug("[realtime] page sync failed", error);
          part.forEach(retry);
        }
      }
    }
  };

  /**
   * After missed events: reads the loaded rows again (a missing one is gone) plus everything changed
   * meanwhile, and patches the list in place like a live event does.
   */
  const catchUpList = async () => {
    const workspace = env.getWorkspace();
    const list = currentList();
    const since = missedSince;
    const gap = gaps;
    if (!workspace || !list || since === undefined) {
      missedSince = undefined;
      return;
    }

    const writtenAt = writes.latestWriteAt();
    if (
      drag.isAnyDragging() ||
      list.isBusy() ||
      !list.getParams() ||
      (writtenAt !== undefined && now() - writtenAt < LOCAL_WRITE_HOLD_MS)
    ) {
      listCatchUp.request(RETRY_MS);
      return;
    }

    try {
      const changed = new Map<string, string[]>();
      for (const projectId of env.getProjectIds()) {
        // oxlint-disable-next-line no-await-in-loop -- one request at a time
        changed.set(projectId, await env.changedSince(workspace.slug, projectId, new Date(since - CATCH_UP_MARGIN_MS)));
      }
      const ids = collectCatchUpIds(list.getLoadedIssues(), changed);

      if (countIds(ids) > MAX_CATCH_UP_IDS) await list.reload();
      else {
        for (const [projectId, issueIds] of ids) {
          for (const part of chunk(issueIds, IDS_PER_REQUEST)) {
            const items = part.map(
              (issueId): TSyncItem => ({
                issueId,
                workspaceId: workspace.id,
                projectId,
                topics: new Set(["props"]),
                // nobody to name: catching up highlights nothing
                actors: new Set(),
                deferred: false,
                attempts: 0,
                queuedAt: 0,
                notBefore: 0,
              })
            );
            // oxlint-disable-next-line no-await-in-loop -- one request at a time
            await syncPart(workspace.slug, list, projectId, items);
          }
        }
      }
      // unless events were missed again while loading: the queued run needs it
      if (gaps === gap) missedSince = undefined;
      lastSeenAt = now();
      catchUpFailures = 0;
      // rows on pages that are not loaded cannot be seen here, only counted by the server
      countRefresh.request();
    } catch (error) {
      console.debug("[realtime] page catch-up failed", error);
      listCatchUp.request(backoffDelay(catchUpFailures, isTabVisible()));
      catchUpFailures += 1;
    }
  };

  /** Group counts from the server, after a change that cannot be patched into them. */
  const refreshCounts = async () => {
    const list = currentList();
    if (!list) return;
    if (drag.isAnyDragging() || list.isBusy()) {
      countRefresh.request(RETRY_MS);
      return;
    }

    try {
      const result = await list.refreshCounts();
      countAttempts = 0;
      // someone patched the counts meanwhile: the response may be older than that
      if (result === "outdated") throw new Error("counts changed while loading");
    } catch (error) {
      console.debug("[realtime] page count refresh failed", error);
      countAttempts += 1;
      if (countAttempts < MAX_COUNT_ATTEMPTS) countRefresh.request(RETRY_MS * countAttempts);
      else countAttempts = 0;
    }
  };

  // who changed the views of a key since its last refetch
  const viewActors = new Map<string, Set<TActorId>>();

  const refreshViews = async (key: string) => {
    const workspace = env.getWorkspace();
    if (!workspace) return;
    const actors = [...(viewActors.get(key) ?? [])];
    viewActors.delete(key);
    const route = currentRoute();
    if (key === WORKSPACE_VIEWS_KEY) {
      const openViewId = route.kind === "workspace-view" ? route.viewId : undefined;
      await env.views.refetchWorkspaceViews(workspace.slug, workspace.id, openViewId, actors);
    } else if (key.startsWith(PROJECT_VIEWS_KEY)) {
      const projectId = key.slice(PROJECT_VIEWS_KEY.length);
      const isOpen = route.kind === "board" && route.scope === "view" && route.projectId === projectId;
      await env.views.refetchProjectViews(workspace.slug, projectId, isOpen ? route.scopeId : undefined, actors);
    }
  };

  const requestViews = (key: string, actors: readonly TActorId[]) => {
    const known = viewActors.get(key) ?? new Set<TActorId>();
    for (const actor of actors) known.add(actor);
    viewActors.set(key, known);
    views.request(key);
  };

  const titleInput = env.watchTitleInput();
  const drag = env.watchDrag(() => scheduler.poke());
  const scheduler = new SyncScheduler({ run, lastLocalWriteAt: writes.lastWriteAt, isDragging: drag.isDragging });
  const listCatchUp = createCoalescer(catchUpList);
  const countRefresh = createCoalescer(refreshCounts);
  const views = createKeyedRefetch(refreshViews);

  return {
    onIssue: (event) => {
      lastSeenAt = now();
      const workspace = env.getWorkspace();
      if (isDisposed || event.w !== workspace?.id || !currentList()) return;
      for (const item of event.items) {
        if (!hasListTopic(item.t)) continue;
        scheduler.push({ issueId: item.i, workspaceId: event.w, projectId: event.p, topics: item.t, actors: item.a });
      }
    },

    onEntity: (event) => {
      const workspace = env.getWorkspace();
      if (isDisposed || event.e !== "view" || event.w !== workspace?.id) return false;
      lastSeenAt = now();

      if (event.p === null) {
        if (!env.views.isWorkspaceListLoaded(currentRoute())) return false;
        requestViews(WORKSPACE_VIEWS_KEY, event.a);
        return true;
      }
      if (!env.views.isProjectListLoaded(event.p, currentRoute())) return false;
      requestViews(PROJECT_VIEWS_KEY + event.p, event.a);
      return true;
    },

    catchUp: () => {
      if (isDisposed) return;
      missedSince = Math.min(missedSince ?? lastSeenAt, lastSeenAt);
      gaps += 1;
      listCatchUp.request();
      const route = currentRoute();
      if (env.views.isWorkspaceListLoaded(route)) views.request(WORKSPACE_VIEWS_KEY);
      const projectIds = new Set(env.views.loadedProjectIds());
      if (route.kind === "board" && route.scope === "view") projectIds.add(route.projectId);
      for (const projectId of projectIds) views.request(PROJECT_VIEWS_KEY + projectId);
    },

    dispose: () => {
      isDisposed = true;
      scheduler.dispose();
      listCatchUp.dispose();
      countRefresh.dispose();
      views.dispose();
      drag.dispose();
      titleInput.dispose();
    },
  };
};
