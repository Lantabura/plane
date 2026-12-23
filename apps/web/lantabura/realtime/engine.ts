/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Wires the SSE connection to the sync modules; one instance per tab.
import { comparer, reaction } from "mobx";
import { ALL_ISSUES } from "@plane/constants";
import type { TIssue } from "@plane/types";
import type { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import type { RootStore } from "@/store/root.store";
import { missingCopies } from "../copy-on-top/copy-on-top";
import { fetchGroupCounts, listServer, realtimeIssueService } from "./api";
import { applyBoardResults } from "./board-sync";
import { RealtimeConnection } from "./connection";
import { ISSUE_TOPICS } from "./contract";
import type { TEntityEvent, TIssueEvent } from "./contract";
import { syncGroupCounts } from "./counts-sync";
import { chunk, collectIds } from "./decisions";
import { getOpenIssues, getRelatedIssues, syncDetail } from "./detail-sync";
import { watchDrag, watchTitleInput } from "./dom-guards";
import { createEntityAdapters } from "./entity-stores";
import { createEntitySync, routeEntityEvent } from "./entity-sync";
import { highlightIssue } from "./highlight";
import { noteVisit } from "./home-recents";
import { createHomeSync } from "./home-sync";
import { createIntakeSync } from "./intake-sync";
import { localWrites } from "./local-writes";
import { createNotificationSync } from "./notification-sync";
import { createPageSync } from "./page-sync";
import { createPagesSync } from "./pages-sync";
import { createProjectSync } from "./project-sync";
import { parseRoute } from "./route";
import { backoffDelay, createCoalescer, isTabVisible, LOCAL_WRITE_HOLD_MS, SyncScheduler } from "./scheduler";
import type { TSyncItem } from "./scheduler";

// ids per request, which keeps the query string short
const IDS_PER_REQUEST = 50;
// overlap for the catch-up query, so that a small clock difference between services loses nothing
const CATCH_UP_MARGIN_MS = 60_000;
const MAX_ATTEMPTS = 3;
const MAX_COUNT_ATTEMPTS = 3;
const RETRY_MS = 1_000;
const TITLE_RETRY_MS = 2_000;

export const startRealtime = (rootStore: RootStore) => {
  let me: string | undefined;
  // server time up to which this tab is known to have had the stream
  let seenAt = Date.now();
  let seenBeforeHello = seenAt;
  let clockOffset = 0;
  let missedSince: number | undefined;
  let gaps = 0;
  let catchUpFailures = 0;
  let countAttempts = 0;
  const sawStream = () => {
    seenAt = Date.now() + clockOffset;
  };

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

    const countsUncertain = applyBoardResults(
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
        onApplied: entitySync.checkReferences,
      },
      fresh,
      issues
    );
    if (countsUncertain) countRefresh.request();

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
    const merged = new Set<string>();
    for (const part of chunk(boardItems, IDS_PER_REQUEST)) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- one request at a time
        for (const issueId of await syncBoard(workspaceSlug, part)) merged.add(issueId);
      } catch (error) {
        console.debug("[realtime] board sync failed", error);
        part.forEach(retry);
      }
    }

    const open = getOpenIssues(rootStore, currentRoute());
    const related = getRelatedIssues(rootStore, open);
    await syncDetail(
      {
        rootStore,
        workspaceSlug,
        me,
        open,
        related,
        retry,
        isFresh,
        protectTitle,
        onApplied: entitySync.checkReferences,
      },
      items,
      merged
    );
  };

  /** Only for a board that shows nothing yet: it clears the list, and with it scroll position and loaded pages. */
  const loadBoard = async (workspaceSlug: string, board: NonNullable<ReturnType<typeof getBoard>>) => {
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

  /**
   * After missed events: reads the loaded cards again (a missing one is gone) plus everything changed
   * meanwhile, and patches the board in place like a live event does.
   */
  const catchUpBoard = async () => {
    const workspaceSlug = rootStore.router.workspaceSlug;
    const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
    const board = getBoard();
    const since = missedSince;
    const gap = gaps;
    if (!workspaceSlug || !workspaceId || !board || since === undefined) {
      missedSince = undefined;
      return;
    }

    const writtenAt = localWrites.latestWriteAt();
    const loader = board.store.getIssueLoader();
    if (
      drag.isAnyDragging() ||
      loader === "init-loader" ||
      loader === "mutation" ||
      (writtenAt !== undefined && Date.now() - writtenAt < LOCAL_WRITE_HOLD_MS)
    ) {
      boardRefetch.request(RETRY_MS);
      return;
    }

    try {
      if (!board.store.groupedIssueIds) await loadBoard(workspaceSlug, board);
      else {
        const changed = await realtimeIssueService.changedSince(
          workspaceSlug,
          board.projectId,
          new Date(since - CATCH_UP_MARGIN_MS)
        );
        const ids = new Set([...collectIds(board.store.groupedIssueIds), ...changed]);
        const items = Array.from(
          ids,
          (issueId): TSyncItem => ({
            issueId,
            workspaceId,
            projectId: board.projectId,
            topics: new Set(["props"]),
            // nobody to name: catching up highlights nothing
            actors: new Set(),
            deferred: false,
            attempts: 0,
            queuedAt: 0,
            notBefore: 0,
          })
        );
        for (const part of chunk(items, IDS_PER_REQUEST)) {
          // oxlint-disable-next-line no-await-in-loop -- one request at a time
          await syncBoard(workspaceSlug, part);
        }
      }
      // unless events were missed again while loading: the queued run needs it
      if (gaps === gap) missedSince = undefined;
      catchUpFailures = 0;
      // changes to work items on pages that are not loaded cannot be seen here, only counted by the server
      countRefresh.request();
    } catch (error) {
      console.debug("[realtime] board catch-up failed", error);
      boardRefetch.request(backoffDelay(catchUpFailures, isTabVisible()));
      catchUpFailures += 1;
    }
  };

  /** Group counts from the server, after a change that cannot be patched into them. */
  const refreshCounts = async () => {
    const workspaceSlug = rootStore.router.workspaceSlug;
    const board = getBoard();
    const { paginationOptions } = board?.store ?? {};
    if (!workspaceSlug || !board || !paginationOptions || !board.store.groupedIssueIds) return;

    const loader = board.store.getIssueLoader();
    if (drag.isAnyDragging() || loader === "init-loader" || loader === "mutation") {
      countRefresh.request(RETRY_MS);
      return;
    }

    const params = board.filterStore.getFilterParams(
      paginationOptions,
      board.scopeId ?? board.projectId,
      undefined,
      undefined,
      undefined
    );
    try {
      const result = await syncGroupCounts({
        store: board.store,
        allIssuesKey: ALL_ISSUES,
        fetch: () => fetchGroupCounts(workspaceSlug, board.projectId, params),
        isCurrent: () => {
          const now = getBoard();
          return now?.store === board.store && now.projectId === board.projectId && now.scopeId === board.scopeId;
        },
      });
      countAttempts = 0;
      // someone patched the counts meanwhile: the response may be older than that
      if (result === "outdated") throw new Error("counts changed while loading");
    } catch (error) {
      console.debug("[realtime] group count refresh failed", error);
      countAttempts += 1;
      if (countAttempts < MAX_COUNT_ATTEMPTS) countRefresh.request(RETRY_MS * countAttempts);
      else countAttempts = 0;
    }
  };

  const handleEntityEvent = (event: TEntityEvent) => {
    sawStream();
    // several modules may care about one event (a view list and the view's work items), so all are asked
    const handled = [projectSync.onEntity(event), pageSync.onEntity(event), ...r3.map((m) => m.onEntity(event))].some(
      Boolean
    );
    if (!routeEntityEvent(event, rootStore.workspaceRoot.currentWorkspace?.id, entitySync) && !handled) {
      console.debug("[realtime] ignored entity event", event.e);
    }
  };

  const handleIssueEvent = (event: TIssueEvent) => {
    sawStream();
    if (event.w !== rootStore.workspaceRoot.currentWorkspace?.id) return;
    pageSync.onIssue(event);
    for (const module of r3) module.onIssue(event);
    const route = currentRoute();
    const open = getOpenIssues(rootStore, route);
    const related = getRelatedIssues(rootStore, open);
    const isBoardProject = route.kind === "board" && route.projectId === event.p;

    for (const item of event.items) {
      if (!isBoardProject && !open.has(item.i) && !related.has(item.i)) continue;
      scheduler.push({ issueId: item.i, workspaceId: event.w, projectId: event.p, topics: item.t, actors: item.a });
    }
  };

  const catchUp = (reason: string) => {
    // on a reconnect the new `hello` has already moved `seenAt` on
    const from = reason === "reconnect" ? seenBeforeHello : seenAt;
    missedSince = Math.min(missedSince ?? from, from);
    gaps += 1;
    boardRefetch.request();
    notifications.request();
    entitySync.refreshAll();
    projectSync.catchUp();
    pageSync.catchUp();
    for (const module of r3) module.catchUp();
    const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
    if (!workspaceId) return;
    for (const [issueId, projectId] of getOpenIssues(rootStore, currentRoute())) {
      scheduler.push({ issueId, workspaceId, projectId, topics: ISSUE_TOPICS, actors: [] });
    }
  };

  const titleInput = watchTitleInput();
  const drag = watchDrag(() => scheduler.poke());
  const scheduler = new SyncScheduler({ run, lastLocalWriteAt: localWrites.lastWriteAt, isDragging: drag.isDragging });
  const boardRefetch = createCoalescer(catchUpBoard);
  const countRefresh = createCoalescer(refreshCounts);
  const entitySync = createEntitySync({
    adapters: createEntityAdapters(rootStore, listServer),
    getWorkspaceSlug: () => rootStore.router.workspaceSlug,
  });
  // a peek outside its project (Home, Your Work, views) needs that project's labels, cycles and modules
  const stopPeekLoad = reaction(
    () => rootStore.issue.issueDetail.peekIssue?.projectId,
    (projectId) => {
      if (projectId) entitySync.ensureLoaded(projectId);
    },
    { fireImmediately: true }
  );
  // opening a work item is a visit: Recents on Home put it first at once (the server sorts by first visit)
  const stopVisitNote = reaction(
    () => rootStore.issue.issueDetail.peekIssue?.issueId,
    (issueId) => {
      if (issueId) noteVisit(issueId);
    }
  );
  // a board loaded again may have a copy made in this tab on a later page: ask for it, so it is on top again
  const stopCopies = reaction(
    () => {
      const { projectIssues, cycleIssues, moduleIssues, projectViewIssues } = rootStore.issue;
      return [projectIssues, cycleIssues, moduleIssues, projectViewIssues].map((store) => store.groupedIssueIds);
    },
    () => {
      const board = getBoard();
      const workspaceId = rootStore.workspaceRoot.currentWorkspace?.id;
      if (!board || !workspaceId) return;
      for (const issueId of missingCopies(board.store.groupedIssueIds)) {
        const { projectId } = board;
        if (rootStore.issue.issues.issuesMap[issueId]?.project_id !== projectId) continue;
        scheduler.push({ issueId, workspaceId, projectId, topics: ["props"], actors: [] });
      }
    },
    { equals: comparer.shallow }
  );
  const notifications = createNotificationSync(rootStore);
  const projectSync = createProjectSync(rootStore);
  const pageSync = createPageSync(rootStore, { onApplied: entitySync.checkReferences });
  // R3 part 2: Intake, the Pages list and open page, Home
  const r3 = [createIntakeSync(rootStore), createPagesSync(rootStore), createHomeSync(rootStore)];
  const connection = new RealtimeConnection({
    onHello: (event) => {
      me = event.me;
      seenBeforeHello = seenAt;
      clockOffset = Date.parse(event.server_time) - Date.now() || 0;
      sawStream();
    },
    onIssue: handleIssueEvent,
    onNotification: (event) => {
      sawStream();
      if (event.w === rootStore.workspaceRoot.currentWorkspace?.id) notifications.request();
    },
    onEntity: handleEntityEvent,
    onCatchUp: catchUp,
  });

  const wakeUp = () => {
    if (document.visibilityState === "visible") connection.reconnectNow();
  };
  // Closing the stream before the page goes keeps Firefox from logging "connection was interrupted".
  // A page restored from the back-forward cache opens it again; its `hello` catches up like a reconnect.
  const leave = () => connection.stop();
  const comeBack = (event: PageTransitionEvent) => {
    if (event.persisted) connection.start();
  };
  window.addEventListener("online", wakeUp);
  document.addEventListener("visibilitychange", wakeUp);
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", comeBack);
  connection.start();

  return () => {
    window.removeEventListener("online", wakeUp);
    document.removeEventListener("visibilitychange", wakeUp);
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("pageshow", comeBack);
    connection.stop();
    scheduler.dispose();
    boardRefetch.dispose();
    countRefresh.dispose();
    entitySync.dispose();
    stopPeekLoad();
    stopVisitNote();
    stopCopies();
    notifications.dispose();
    projectSync.dispose();
    pageSync.dispose();
    for (const module of r3) module.dispose();
    drag.dispose();
    titleInput.dispose();
  };
};
