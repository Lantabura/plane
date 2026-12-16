/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Connects page-core.ts to the MobX stores of the pages it keeps current: the profile tabs (Your Work), the
// workspace views and the view lists.
import { cloneDeep, set } from "lodash-es";
import { runInAction, toJS } from "mobx";
import { ALL_ISSUES } from "@plane/constants";
import { EIssuesStoreType } from "@plane/types";
import type { TIssue, TIssuesResponse } from "@plane/types";
import { UserService } from "@/services/user.service";
import { ViewService } from "@/services/view.service";
import { WorkspaceService } from "@/services/workspace.service";
import type { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import type { RootStore } from "@/store/root.store";
import { listForPage, realtimeIssueService } from "./api";
import { applyBoardResults } from "./board-sync";
import type { TBoardStore } from "./board-sync";
import { syncGroupCounts } from "./counts-sync";
import { collectIds } from "./decisions";
import { watchDrag, watchTitleInput } from "./dom-guards";
import { getOpenIssues } from "./detail-sync";
import { refetchList } from "./entity-stores";
import { highlightIssue } from "./highlight";
import type { TPageEnv, TPageList } from "./page-core";
import { decideViewFilters, toListParams } from "./page-decisions";
import type { TProfileTab, TRealtimeRoute } from "./route";

const userService = new UserService();
const workspaceService = new WorkspaceService();
const viewService = new ViewService();

// the profile endpoint returns everything a user is involved in; the tab narrows it like the store does
const TAB_PARAMS: Record<TProfileTab, (userId: string) => Record<string, string>> = {
  assigned: (userId) => ({ assignees: userId }),
  created: (userId) => ({ created_by: userId }),
  subscribed: (userId) => ({ subscriber: userId }),
};

const isLoading = (store: BaseIssuesStore) => {
  const loader = store.getIssueLoader();
  return loader === "init-loader" || loader === "mutation";
};

type TParams = Partial<Record<string, string | boolean | undefined>>;

export const createPageEnv = (rootStore: RootStore): TPageEnv => {
  // looked up on every use: the stores are rebuilt on sign-out
  const root = () => rootStore.issue;
  const me = () => rootStore.user.data?.id;

  const getWorkspace = () => {
    const slug = rootStore.router.workspaceSlug;
    const id = rootStore.workspaceRoot.currentWorkspace?.id;
    return slug && id ? { id, slug } : undefined;
  };

  /** What both lists have in common, whatever store sits behind them. */
  const createList = (input: {
    key: string;
    store: BaseIssuesStore;
    showSubIssues: () => boolean;
    isCurrent: () => boolean;
    getFilterParams: () => TParams | undefined;
    fetchCounts: (params: TParams) => Promise<TIssuesResponse>;
    reload: () => Promise<unknown>;
  }): TPageList => {
    const { store } = input;
    return {
      key: input.key,
      isBusy: () => !input.isCurrent() || isLoading(store) || !store.groupedIssueIds,
      getParams: () => (store.paginationOptions ? toListParams(input.getFilterParams()) : undefined),
      getLoadedIssues: () =>
        collectIds(store.groupedIssueIds).flatMap((id) => {
          const projectId = root().issues.issuesMap[id]?.project_id;
          return projectId ? [{ id, projectId }] : [];
        }),
      apply: (changes, results) =>
        applyBoardResults(
          {
            store: store as TBoardStore,
            issues: root().issues,
            allIssuesKey: ALL_ISSUES,
            scope: {},
            showSubIssues: input.showSubIssues(),
            me: me(),
            highlight: highlightIssue,
          },
          changes,
          results
        ),
      refreshCounts: () =>
        syncGroupCounts({
          store,
          allIssuesKey: ALL_ISSUES,
          // the page's own query reduced to one work item per group: every group's total comes with it
          fetch: () => {
            const params = input.getFilterParams();
            if (!params) throw new Error("filters not loaded");
            return input.fetchCounts({ ...params, per_page: "1", cursor: "1:0:0" });
          },
          isCurrent: input.isCurrent,
        }),
      reload: async () => {
        await input.reload();
      },
    };
  };

  const getProfileList = (userId: string, tab: TProfileTab): TPageList => {
    const store = root().profileIssues as unknown as BaseIssuesStore;
    const filterStore = root().profileIssuesFilter;
    const getFilterParams = () => {
      if (!store.paginationOptions || !filterStore.appliedFilters) return undefined;
      return {
        ...filterStore.getFilterParams(store.paginationOptions, userId, undefined, undefined, undefined),
        ...TAB_PARAMS[tab](userId),
      };
    };
    const slug = () => rootStore.router.workspaceSlug ?? "";
    return createList({
      key: `profile:${userId}:${tab}`,
      store,
      // the store keeps the tab it loaded; while it still holds another one the page is switching
      isCurrent: () => root().profileIssues.currentView === tab && root().userId === userId,
      showSubIssues: () => !!filterStore.issueFilters?.displayFilters?.sub_issue,
      getFilterParams,
      fetchCounts: (params) => userService.getUserProfileIssues(slug(), userId, params),
      reload: () => root().profileIssues.fetchIssuesWithExistingPagination(slug(), userId, "mutation"),
    });
  };

  const getWorkspaceViewList = (viewId: string): TPageList => {
    const store = root().workspaceIssues as unknown as BaseIssuesStore;
    const filterStore = root().workspaceIssuesFilter;
    const slug = () => rootStore.router.workspaceSlug ?? "";
    return createList({
      key: `workspace-view:${viewId}`,
      store,
      isCurrent: () => root().globalViewId === viewId,
      showSubIssues: () => !!filterStore.issueFilters?.displayFilters?.sub_issue,
      getFilterParams: () => {
        if (!store.paginationOptions || !filterStore.getAppliedFilters(viewId)) return undefined;
        // for the static views this includes their "mine" condition
        return filterStore.getFilterParams(store.paginationOptions, viewId, undefined, undefined, undefined);
      },
      fetchCounts: (params) => workspaceService.getViewIssues(slug(), params),
      reload: () => root().workspaceIssues.fetchIssuesWithExistingPagination(slug(), viewId, "mutation"),
    });
  };

  const getList = (route: TRealtimeRoute) => {
    if (route.kind === "profile") return getProfileList(route.userId, route.tab);
    if (route.kind === "workspace-view") return getWorkspaceViewList(route.viewId);
    return undefined;
  };

  /** Shows the filters the open view has now, unless the user works with unsaved filters of their own. */
  const applyOpenViewFilters = (workspaceSlug: string, viewId: string, saved: object | undefined) => {
    const view = rootStore.globalView.getViewDetailsById(viewId);
    if (!view) return;
    const current = toJS(root().workspaceIssuesFilter.filters[viewId]?.richFilters);
    if (decideViewFilters({ saved, next: toJS(view.rich_filters), current }) !== "apply") return;

    const { workItemFilters } = rootStore;
    // the filter row of the page: resetting it fetches the work items through the store's filter callback
    if (workItemFilters.getFilter(EIssuesStoreType.GLOBAL, viewId)) {
      workItemFilters.resetExpression(EIssuesStoreType.GLOBAL, viewId, view.rich_filters);
    } else {
      void root().workspaceIssuesFilter.updateFilterExpression(workspaceSlug, viewId, view.rich_filters);
    }
  };

  const views: TPageEnv["views"] = {
    isWorkspaceListLoaded: (route) =>
      route.kind === "workspace-view" ||
      route.kind === "workspace-views" ||
      (rootStore.globalView.currentWorkspaceViews?.length ?? 0) > 0,
    refetchWorkspaceViews: async (workspaceSlug, workspaceId, openViewId) => {
      const { globalView } = rootStore;
      const saved = openViewId ? cloneDeep(toJS(globalView.getViewDetailsById(openViewId)?.rich_filters)) : undefined;
      // the fetch only adds, so views that are gone from the response are dropped
      await refetchList({ map: globalView.globalViewMap, projectIdOf: (view) => view.workspace }, workspaceId, () =>
        globalView.fetchAllGlobalViews(workspaceSlug)
      );
      if (openViewId) applyOpenViewFilters(workspaceSlug, openViewId, saved);
    },
    isProjectListLoaded: (projectId) => !!rootStore.projectView.fetchedMap[projectId],
    loadedProjectIds: () =>
      Object.keys(rootStore.projectView.fetchedMap).filter((id) => rootStore.projectView.fetchedMap[id]),
    refetchProjectViews: async (workspaceSlug, projectId) => {
      const { projectView } = rootStore;
      // the store's own fetch returns nothing and only adds
      await refetchList({ map: projectView.viewMap, projectIdOf: (view) => view.project }, projectId, async () => {
        const list = await viewService.getViews(workspaceSlug, projectId);
        runInAction(() => {
          for (const view of list) set(projectView.viewMap, [view.id], view);
        });
        return list;
      });
    },
  };

  return {
    getPathname: () => window.location.pathname,
    getWorkspace,
    getList,
    getProjectIds: () => rootStore.projectRoot.project.joinedProjectIds,
    fetchIssues: (workspaceSlug, projectId, ids, params): Promise<TIssue[]> =>
      listForPage(workspaceSlug, projectId, ids, params),
    changedSince: (workspaceSlug, projectId, since) =>
      realtimeIssueService.changedSince(workspaceSlug, projectId, since),
    getOpenIssueIds: (route) => new Set(getOpenIssues(rootStore, route).keys()),
    getIssueName: (issueId) => root().issues.issuesMap[issueId]?.name,
    watchDrag,
    watchTitleInput,
    views,
  };
};
