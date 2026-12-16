/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2, Pages. An `entity` event with `e: "page"` means a page's name, access, lock, archive state, parent or
// owner changed, or a page was created, deleted or taken out of the project (never its description: the editor is
// collaborative through the live server). The Pages list of the project is fetched again and reconciled in place;
// the open page is updated in its store instance, and the reader is sent to the list when the page is gone.
// Pure: the stores, the service and the toast sit behind `TPagesSyncDeps`.
import { reconcileIds } from "./decisions";
import { pageNotices, diffPage } from "./pages-decisions";
import type { TPageData, TPageFields, TPageNotice } from "./pages-decisions";
import { createRefetchQueue } from "./project-fetch-queue";
import type { TRealtimeRoute } from "./route";
import type { TSyncModule } from "./sync-module";

export type TPagesNotice = TPageNotice | "gone";

export type TPagesSyncDeps = {
  debounceMs?: number;
  retryMs?: number;
  getWorkspace: () => { id: string; slug: string } | undefined;
  getRoute: () => TRealtimeRoute;
  /** The store is fetching the list itself: that load brings the current state anyway, ask again afterwards. */
  isListBusy: () => boolean;
  /** Ids the store holds for the project. */
  listPageIds: (projectId: string) => string[];
  /** The page in the store; undefined when this tab has not loaded it (or has just deleted it). */
  getPage: (pageId: string) => TPageFields | undefined;
  /** Throws on failure. */
  fetchList: (workspaceSlug: string, projectId: string) => Promise<TPageData[]>;
  /** "gone" when the server says the page is deleted or no longer readable by this user. Throws on other failures. */
  fetchPage: (workspaceSlug: string, projectId: string, pageId: string) => Promise<TPageData | "gone">;
  /** Updates the page in the store, or adds it. */
  applyPage: (page: TPageData) => void;
  removePages: (pageIds: string[]) => void;
  highlight: (pageIds: string[]) => void;
  notify: (notice: TPagesNotice) => void;
  /** Takes the reader to the project's Pages list. */
  leave: (workspaceSlug: string, projectId: string) => void;
};

export const createPagesSyncCore = (deps: TPagesSyncDeps): TSyncModule => {
  const refreshList = async () => {
    const workspace = deps.getWorkspace();
    const route = deps.getRoute();
    if (!workspace || route.kind !== "pages") return;
    if (deps.isListBusy()) throw new Error("pages list is loading");

    const { projectId } = route;
    const before = deps.listPageIds(projectId);
    const server = await deps.fetchList(workspace.slug, projectId);
    // the reader moved to another workspace while the request ran
    if (deps.getWorkspace()?.id !== workspace.id) return;

    // what this tab added or removed itself while the request ran stays as it is
    const { ids, removed } = reconcileIds(
      before,
      deps.listPageIds(projectId),
      server.map((page) => page.id)
    );
    const keep = new Set(ids);

    const changed: string[] = [];
    for (const page of server) {
      if (!keep.has(page.id)) continue;
      const known = deps.getPage(page.id);
      // a change this tab made itself is in the store already: nothing differs, nothing is marked
      if (!known || diffPage(known, page).length > 0) changed.push(page.id);
      deps.applyPage(page);
    }
    if (removed.length > 0) deps.removePages(removed);
    if (changed.length > 0) deps.highlight(changed);
  };

  const refreshOpen = async () => {
    const workspace = deps.getWorkspace();
    const route = deps.getRoute();
    if (!workspace || route.kind !== "page") return;
    const { projectId, pageId } = route;
    // not loaded yet (the page's own load brings the current state), or deleted by this tab
    if (!deps.getPage(pageId)) return;

    const server = await deps.fetchPage(workspace.slug, projectId, pageId);
    const now = deps.getRoute();
    // left the page while the request ran
    if (deps.getWorkspace()?.id !== workspace.id || now.kind !== "page" || now.pageId !== pageId) return;

    if (server === "gone") {
      deps.notify("gone");
      deps.leave(workspace.slug, projectId);
      return;
    }
    const known = deps.getPage(pageId);
    if (!known) return;
    const notices = pageNotices(known, server);
    deps.applyPage(server);
    for (const notice of notices) deps.notify(notice);
  };

  const list = createRefetchQueue({ run: refreshList, debounceMs: deps.debounceMs, retryMs: deps.retryMs });
  const open = createRefetchQueue({ run: refreshOpen, debounceMs: deps.debounceMs, retryMs: deps.retryMs });

  const request = (projectId: string | null, pageIds: readonly string[] | undefined) => {
    const route = deps.getRoute();
    if (projectId !== null && "projectId" in route && route.projectId !== projectId) return;
    if (route.kind === "pages") list.request();
    // an event without ids may concern any page
    else if (route.kind === "page" && (!pageIds || pageIds.length === 0 || pageIds.includes(route.pageId))) {
      open.request();
    }
  };

  return {
    onIssue: () => undefined,

    onEntity: (event) => {
      if (event.e !== "page") return false;
      if (event.w === deps.getWorkspace()?.id) request(event.p, event.ids);
      return true;
    },

    catchUp: () => request(null, undefined),

    dispose: () => {
      list.dispose();
      open.dispose();
    },
  };
};
