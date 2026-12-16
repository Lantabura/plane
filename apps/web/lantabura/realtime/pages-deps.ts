/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Connects pages-core.ts to the project page store and its service. The store's own fetches set a `loader`
// (the list and the page show a spinner then) and do not take over the name of a page they already hold, so
// the same requests are made here and merged without either.
import { set, unset } from "lodash-es";
import { runInAction, toJS } from "mobx";
import { API_BASE_URL } from "@plane/constants";
import type { TPage } from "@plane/types";
import { ProjectPageService } from "@/services/page";
import { APIService } from "@/services/api.service";
import type { TBasePageServices } from "@/store/pages/base-page";
import { ProjectPage } from "@/store/pages/project-page";
import type { RootStore } from "@/store/root.store";
import { highlightIssue } from "./highlight";
import { getProjectHost } from "./project-host";
import { createNameEchoGuard, isPageGone, pagesListPath, pickAppliedFields } from "./pages-decisions";
import type { TPageData } from "./pages-decisions";
import type { TPagesNotice, TPagesSyncDeps } from "./pages-core";
import { parseRoute } from "./route";

const NOTICE_KEYS: Record<TPagesNotice, string> = {
  gone: "page_realtime.gone",
  locked: "page_realtime.locked",
  unlocked: "page_realtime.unlocked",
  archived: "page_realtime.archived",
  restored: "page_realtime.restored",
};

/** The page without the view of the visit being counted (`track_visit=false`) and with the status of a failure. */
class PageProbe extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async fetch(workspaceSlug: string, projectId: string, pageId: string): Promise<TPageData | "gone"> {
    try {
      const response = await this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/pages/${pageId}/`, {
        params: { track_visit: false },
      });
      return response?.data as TPageData;
    } catch (error) {
      if (isPageGone((error as { response?: { status?: number } })?.response?.status)) return "gone";
      throw error;
    }
  }
}

const probe = new PageProbe();
const listService = new ProjectPageService();
const nameGuard = createNameEchoGuard();

const showToast = async (type: "info" | "warning", title: string) => {
  // loaded on demand: the toast module pulls in the UI kit
  const { setToast } = await import("@plane/blocks/toast");
  setToast({ type, title });
};

export const createPagesDeps = (rootStore: RootStore): TPagesSyncDeps => {
  // looked up on every use: the stores are rebuilt on sign-out
  const store = () => rootStore.projectPages;

  return {
    getWorkspace: () => {
      const slug = rootStore.router.workspaceSlug;
      const id = rootStore.workspaceRoot.currentWorkspace?.id;
      return slug && id ? { slug, id } : undefined;
    },
    getRoute: () => parseRoute(window.location.pathname),
    isListBusy: () => store().loader !== undefined,
    listPageIds: (projectId) => store().getCurrentProjectPageIds(projectId),
    getPage: (pageId) => {
      const page = store().getPageById(pageId);
      if (!page) return undefined;
      return {
        name: page.name,
        access: page.access,
        is_locked: page.is_locked,
        archived_at: page.archived_at,
        owned_by: page.owned_by,
        project_ids: toJS(page.project_ids),
        logo_props: toJS(page.logo_props),
        color: page.color,
      };
    },
    fetchList: (workspaceSlug, projectId) => listService.fetchAll(workspaceSlug, projectId) as Promise<TPageData[]>,
    fetchPage: (workspaceSlug, projectId, pageId) => probe.fetch(workspaceSlug, projectId, pageId),
    applyPage: (data) => {
      const pages = store();
      const existing = pages.getPageById(data.id);
      runInAction(() => {
        if (!existing) {
          set(pages.data, [data.id], new ProjectPage(rootStore, data as TPage));
          return;
        }
        // never the description: the editor is collaborative and keeps its own content
        existing.mutateProperties(pickAppliedFields(data), false);
        if (typeof data.name === "string" && data.name !== existing.name) {
          // taking the name over would make the page save it again 2 s later
          nameGuard.expect(existing, (existing as unknown as { services: TBasePageServices }).services, data.name);
          existing.updateTitle(data.name);
        }
      });
    },
    removePages: (pageIds) => {
      const pages = store();
      runInAction(() => {
        for (const pageId of pageIds) {
          unset(pages.data, [pageId]);
          if (rootStore.favorite.entityMap[pageId]) rootStore.favorite.removeFavoriteFromStore(pageId);
        }
      });
    },
    // the page ids share the set of the work item highlight; the ids never collide
    highlight: (pageIds) => pageIds.forEach(highlightIssue),
    notify: (notice) => {
      const host = getProjectHost();
      if (!host) return;
      void showToast(notice === "gone" ? "warning" : "info", host.t(NOTICE_KEYS[notice]));
    },
    leave: (workspaceSlug, projectId) => {
      const path = pagesListPath(workspaceSlug, projectId);
      const host = getProjectHost();
      if (host) host.navigate(path);
      else window.location.assign(path);
    },
  };
};
