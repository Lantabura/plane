/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Wires the SSE connection to the sync modules; one instance per tab.
import { ALL_ISSUES } from "@plane/constants";
import type { TIssue } from "@plane/types";
import type { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import type { RootStore } from "@/store/root.store";
import { realtimeIssueService } from "./api";
import { applyBoardResults } from "./board-sync";
import { RealtimeConnection } from "./connection";
import { ISSUE_TOPICS } from "./contract";
import type { TIssueEvent } from "./contract";
import { getOpenIssues, getRelatedIssues, syncDetail } from "./detail-sync";
import { watchDrag, watchTitleInput } from "./dom-guards";
import { highlightIssue } from "./highlight";
import { localWrites } from "./local-writes";
import { createNotificationSync } from "./notification-sync";
import { parseRoute } from "./route";
import { createCoalescer, LOCAL_WRITE_HOLD_MS, SyncScheduler } from "./scheduler";
import type { TSyncItem } from "./scheduler";

// above this a full refetch of the board is cheaper than patching it
const MAX_PATCHED_ISSUES = 50;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 1_000;
const TITLE_RETRY_MS = 2_000;

export const startRealtime = (rootStore: RootStore) => {
  let me: string | undefined;

  const currentRoute = () => parseRoute(window.location.pathname);

  const getBoard = () => {
    const route = currentRoute();
    if (route.kind !== "board") return undefined;
    const root = rootStore.issue;
    const [store, filterStore] = {
      project: [root.projectIssues, root.projectIssuesFilter],
      cycle: [root.cycleIssues, root.cycleIssuesFilter],
      module: [root.moduleIssues, root.moduleIssuesFilter],
      view: [root.projectViewIssues, root.projectViewIssuesFilter],
    }[route.scope] as [unknown, typeof root.projectIssuesFilter];
    // the concrete classes expose more than the interfaces of the root store
    return { ...route, store: store as BaseIssuesStore, filterStore };
  };

  const retry = (item: TSyncItem) => {
    if (item.attempts >= MAX_ATTEMPTS) return;
    scheduler.push(item, { delayMs: RETRY_MS, attempts: item.attempts + 1, deferred: item.deferred });
  };

  const isFresh = (item: TSyncItem, since: number) => {
    const writtenAt = localWrites.lastWriteAt(item.issueId);
    if (writtenAt === undefined || writtenAt < since) return true;
    // the response may not contain that write yet; the scheduler holds the item back for 4 s
    scheduler.push(item, { deferred: true });
    return false;
  };

  const protectTitle = (item: TSyncItem, server: TIssue) => {
    const current = rootStore.issue.issues.issuesMap[item.issueId];
    if (!current || current.name === server.name || !titleInput.isBusy()) return server;
    if (!getOpenIssues(rootStore, currentRoute()).has(item.issueId)) return server;
    scheduler.push({ ...item, topics: ["props"] }, { delayMs: TITLE_RETRY_MS, deferred: item.deferred });
    return { ...server, name: current.name };
  };

  /** @returns the ids whose server state is now in the store */
  const syncBoard = async (workspaceSlug: string, items: TSyncItem[]) => {
    const merged = new Set<string>();
    const board = getBoard();
    if (!board) return merged;

    const applied = board.filterStore.appliedFilters;
    const loader = board.store.getIssueLoader();
    if (!applied || loader === "init-loader" || loader === "mutation") {
      items.forEach(retry);
      return merged;
    }
    if (!board.store.groupedIssueIds) return merged;

    const since = Date.now();
    const results = await realtimeIssueService.list(
      workspaceSlug,
      board.projectId,
      items.map((item) => item.issueId),
      { filters: applied.filters as string | undefined, sub_issue: applied.sub_issue }
    );
    // navigated away while loading
    const now = getBoard();
    if (now?.store !== board.store || now.projectId !== board.projectId || now.scopeId !== board.scopeId) return merged;

    const fresh = items.filter((item) => isFresh(item, since));
    const itemById = new Map(fresh.map((item) => [item.issueId, item]));
    const issues = results.map((issue) => {
      const item = itemById.get(issue.id);
      return item ? protectTitle(item, issue) : issue;
    });

    applyBoardResults(
      {
        store: board.store,
        issues: rootStore.issue.issues,
        allIssuesKey: ALL_ISSUES,
        scope: {
          cycleId: board.scope === "cycle" ? board.scopeId : undefined,
          moduleId: board.scope === "module" ? board.scopeId : undefined,
        },
        showSubIssues: !!board.filterStore.issueFilters?.displayFilters?.sub_issue,
        me,
        highlight: highlightIssue,
      },
      fresh,
      issues
    );

    for (const issue of issues) if (itemById.has(issue.id)) merged.add(issue.id);
    return merged;
  };

  const run = async (batch: TSyncItem[]) => {
    const workspaceSlug = rootStore.router.workspaceSlug;
    const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
    const items = batch.filter((item) => item.workspaceId === workspaceId);
    if (!workspaceSlug || items.length === 0) return;

    const board = getBoard();
    // `sub_issues` alone still changes a card: its count of sub work items
    const boardItems = items.filter(
      (item) => item.projectId === board?.projectId && (item.topics.has("props") || item.topics.has("sub_issues"))
    );
    let merged = new Set<string>();
    if (boardItems.length > MAX_PATCHED_ISSUES) boardRefetch.request(0);
    else if (boardItems.length > 0) {
      try {
        merged = await syncBoard(workspaceSlug, boardItems);
      } catch (error) {
        console.debug("[realtime] board sync failed", error);
        boardItems.forEach(retry);
      }
    }

    const open = getOpenIssues(rootStore, currentRoute());
    const related = getRelatedIssues(rootStore, open);
    await syncDetail({ rootStore, workspaceSlug, me, open, related, retry, isFresh, protectTitle }, items, merged);
  };

  /** Fallback that reloads the first page of the board, for catch-ups and large batches. */
  const refetchBoard = async () => {
    const workspaceSlug = rootStore.router.workspaceSlug;
    const board = getBoard();
    if (!workspaceSlug || !board) return;

    const writtenAt = localWrites.latestWriteAt();
    if (drag.isAnyDragging() || (writtenAt !== undefined && Date.now() - writtenAt < LOCAL_WRITE_HOLD_MS)) {
      boardRefetch.request(RETRY_MS);
      return;
    }

    const { projectIssues, cycleIssues, moduleIssues, projectViewIssues } = rootStore.issue;
    const { projectId, scopeId = "" } = board;
    if (board.scope === "project") {
      await projectIssues.fetchIssuesWithExistingPagination(workspaceSlug, projectId, "mutation");
    } else if (board.scope === "cycle") {
      await cycleIssues.fetchIssuesWithExistingPagination(workspaceSlug, projectId, "mutation", scopeId);
    } else if (board.scope === "module") {
      await moduleIssues.fetchIssuesWithExistingPagination(workspaceSlug, projectId, "mutation", scopeId);
    } else {
      await projectViewIssues.fetchIssuesWithExistingPagination(workspaceSlug, projectId, scopeId, "mutation");
    }
  };

  const handleIssueEvent = (event: TIssueEvent) => {
    if (event.w !== rootStore.workspaceRoot.currentWorkspace?.id) return;
    const route = currentRoute();
    const open = getOpenIssues(rootStore, route);
    const related = getRelatedIssues(rootStore, open);
    const isBoardProject = route.kind === "board" && route.projectId === event.p;

    for (const item of event.items) {
      if (!isBoardProject && !open.has(item.i) && !related.has(item.i)) continue;
      scheduler.push({ issueId: item.i, workspaceId: event.w, projectId: event.p, topics: item.t, actors: item.a });
    }
  };

  const catchUp = () => {
    boardRefetch.request();
    notifications.request();
    const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
    if (!workspaceId) return;
    for (const [issueId, projectId] of getOpenIssues(rootStore, currentRoute())) {
      scheduler.push({ issueId, workspaceId, projectId, topics: ISSUE_TOPICS, actors: [] });
    }
  };

  const titleInput = watchTitleInput();
  const drag = watchDrag(() => scheduler.poke());
  const scheduler = new SyncScheduler({ run, lastLocalWriteAt: localWrites.lastWriteAt, isDragging: drag.isDragging });
  const boardRefetch = createCoalescer(refetchBoard);
  const notifications = createNotificationSync(rootStore);
  const connection = new RealtimeConnection({
    onHello: (event) => {
      me = event.me;
    },
    onIssue: handleIssueEvent,
    onNotification: (event) => {
      if (event.w === rootStore.workspaceRoot.currentWorkspace?.id) notifications.request();
    },
    // project entities are handled in a later phase
    onEntity: (event) => console.debug("[realtime] ignored entity event", event.e),
    onCatchUp: catchUp,
  });

  const wakeUp = () => {
    if (document.visibilityState === "visible") connection.reconnectNow();
  };
  window.addEventListener("online", wakeUp);
  document.addEventListener("visibilitychange", wakeUp);
  connection.start();

  return () => {
    window.removeEventListener("online", wakeUp);
    document.removeEventListener("visibilitychange", wakeUp);
    connection.stop();
    scheduler.dispose();
    boardRefetch.dispose();
    notifications.dispose();
    drag.dispose();
    titleInput.dispose();
  };
};
