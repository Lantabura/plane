/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Connects page-core.ts to the MobX stores of the pages it keeps current: the profile tabs (Your Work), the
// workspace views and the view lists.
import { cloneDeep, isEqual, pickBy, set } from "lodash-es";
import { runInAction, toJS } from "mobx";
import { ALL_ISSUES, EIssueFilterType } from "@plane/constants";
import { EIssueLayoutTypes, EIssuesStoreType } from "@plane/types";
import type {
  IIssueDisplayFilterOptions,
  IIssueDisplayProperties,
  TIssue,
  TIssuesResponse,
  TWorkItemFilterExpression,
} from "@plane/types";
import { UserService } from "@/services/user.service";
import { ViewService } from "@/services/view.service";
import { WorkspaceService } from "@/services/workspace.service";
import type { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import type { RootStore } from "@/store/root.store";
import { listForPage, realtimeIssueService } from "./api";
import { applyBoardResults } from "./board-sync";
import type { TBoardStore } from "./board-sync";
import { syncGroupCounts } from "./counts-sync";
import type { TActorId } from "./contract";
import { collectIds } from "./decisions";
import { watchDrag, watchTitleInput } from "./dom-guards";
import { getOpenIssues } from "./detail-sync";
import { refetchList } from "./entity-stores";
import { highlightIssue } from "./highlight";
import type { TPageEnv, TPageList } from "./page-core";
import { decideViewFilters, toListParams } from "./page-decisions";
import { getProjectHost } from "./project-host";
import type { TProfileTab, TRealtimeRoute } from "./route";
import { parseRoute } from "./route";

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

  /** What a view shows: its filters, display filters and display properties. */
  type TViewState = {
    filters: TWorkItemFilterExpression | undefined;
    display: IIssueDisplayFilterOptions | undefined;
    properties: IIssueDisplayProperties | undefined;
  };

  /** Someone saved the open view while this user works with unsaved changes of their own: they keep them. */
  const notifyViewChanged = async (actors: readonly TActorId[]) => {
    const host = getProjectHost();
    if (!host) return;
    const actor = actors.find((id) => id && id !== me());
    const name =
      (actor && rootStore.memberRoot.getUserDetails(actor)?.display_name) || host.t("lantabura.realtime.someone");
    const { setToast } = await import("@plane/blocks/toast");
    setToast({ type: "info", title: host.t("project_realtime.view_changed_by", { name }) });
  };

  /** Shows the open view as it is now, unless the user works with unsaved changes; then tells them. */
  const applyOpenView = (input: {
    saved: TViewState | undefined;
    next: TViewState;
    current: TViewState;
    actors: readonly TActorId[];
    setFilters: (filters: TWorkItemFilterExpression) => void;
    setDisplay: (changed: IIssueDisplayFilterOptions) => void;
    setProperties: (properties: IIssueDisplayProperties) => void;
  }) => {
    const { next, current } = input;
    const decision = decideViewFilters({ saved: input.saved, next, current });
    if (decision === "keep") return;
    if (decision === "notify") {
      void notifyViewChanged(input.actors);
      return;
    }
    if (!isEqual(current.filters ?? {}, next.filters ?? {})) input.setFilters(next.filters ?? {});
    const display = pickBy(
      next.display ?? {},
      (value, key) => !isEqual(current.display?.[key as keyof IIssueDisplayFilterOptions], value)
    );
    if (Object.keys(display).length > 0) input.setDisplay(display);
    if (!isEqual(current.properties, next.properties) && next.properties) input.setProperties(next.properties);
  };

  /** The workspace views normalise like their filter store does when it loads a view. */
  const workspaceViewState = (
    view: { rich_filters?: unknown; display_filters?: unknown; display_properties?: unknown } | null | undefined
  ): TViewState | undefined => {
    if (!view) return undefined;
    const filterStore = root().workspaceIssuesFilter;
    const display = filterStore.computedDisplayFilters(
      cloneDeep(toJS(view.display_filters ?? {})) as IIssueDisplayFilterOptions,
      {
        layout: EIssueLayoutTypes.SPREADSHEET,
        order_by: "-created_at",
      }
    );
    if (display.order_by === "sort_order") display.order_by = "-created_at";
    return {
      filters: cloneDeep(toJS(view.rich_filters)) as TWorkItemFilterExpression | undefined,
      display,
      properties: filterStore.computedDisplayProperties(
        cloneDeep(toJS(view.display_properties ?? {})) as IIssueDisplayProperties
      ),
    };
  };

  const projectViewState = (
    view: { rich_filters?: unknown; display_filters?: unknown; display_properties?: unknown } | null | undefined
  ): TViewState | undefined => {
    if (!view) return undefined;
    // the same normalisation; the project view store does not expose it in its interface
    const filterStore = root().workspaceIssuesFilter;
    return {
      filters: cloneDeep(toJS(view.rich_filters)) as TWorkItemFilterExpression | undefined,
      display: filterStore.computedDisplayFilters(
        cloneDeep(toJS(view.display_filters ?? {})) as IIssueDisplayFilterOptions
      ),
      properties: filterStore.computedDisplayProperties(
        cloneDeep(toJS(view.display_properties ?? {})) as IIssueDisplayProperties
      ),
    };
  };

  /** What the page applies now; the display filters go through the same normalisation as the view's. */
  const currentState = (
    filters: { richFilters?: unknown; displayFilters?: unknown; displayProperties?: unknown } | undefined,
    normalise: (view: {
      rich_filters?: unknown;
      display_filters?: unknown;
      display_properties?: unknown;
    }) => TViewState | undefined
  ) =>
    normalise({
      rich_filters: filters?.richFilters,
      display_filters: filters?.displayFilters,
      display_properties: filters?.displayProperties,
    }) as TViewState;

  const applyOpenWorkspaceView = (
    workspaceSlug: string,
    viewId: string,
    saved: TViewState | undefined,
    actors: readonly TActorId[]
  ) => {
    const view = rootStore.globalView.getViewDetailsById(viewId);
    const next = workspaceViewState(view);
    if (!view || !next) return;
    const filterStore = root().workspaceIssuesFilter;
    applyOpenView({
      saved,
      next,
      current: currentState(toJS(filterStore.filters[viewId]), workspaceViewState),
      actors,
      setFilters: (filters) => {
        const { workItemFilters } = rootStore;
        // the filter row of the page: resetting it fetches the work items through the store's filter callback
        if (workItemFilters.getFilter(EIssuesStoreType.GLOBAL, viewId)) {
          workItemFilters.resetExpression(EIssuesStoreType.GLOBAL, viewId, filters);
        } else {
          void filterStore.updateFilterExpression(workspaceSlug, viewId, filters);
        }
      },
      setDisplay: (changed) =>
        void filterStore.updateFilters(workspaceSlug, undefined, EIssueFilterType.DISPLAY_FILTERS, changed, viewId),
      setProperties: (properties) =>
        void filterStore.updateFilters(
          workspaceSlug,
          undefined,
          EIssueFilterType.DISPLAY_PROPERTIES,
          properties,
          viewId
        ),
    });
  };

  const applyOpenProjectView = (
    workspaceSlug: string,
    projectId: string,
    viewId: string,
    saved: TViewState | undefined,
    actors: readonly TActorId[]
  ) => {
    const view = rootStore.projectView.viewMap[viewId];
    const next = projectViewState(view);
    if (!view || !next) return;
    const filterStore = root().projectViewIssuesFilter;
    applyOpenView({
      saved,
      next,
      current: currentState(toJS(filterStore.filters[viewId]), projectViewState),
      actors,
      setFilters: (filters) => {
        const { workItemFilters } = rootStore;
        if (workItemFilters.getFilter(EIssuesStoreType.PROJECT_VIEW, viewId)) {
          workItemFilters.resetExpression(EIssuesStoreType.PROJECT_VIEW, viewId, filters);
        } else {
          void filterStore.updateFilterExpression(workspaceSlug, projectId, viewId, filters);
        }
      },
      setDisplay: (changed) =>
        void filterStore.updateFilters(workspaceSlug, projectId, EIssueFilterType.DISPLAY_FILTERS, changed, viewId),
      setProperties: (properties) =>
        void filterStore.updateFilters(
          workspaceSlug,
          projectId,
          EIssueFilterType.DISPLAY_PROPERTIES,
          properties,
          viewId
        ),
    });
  };

  const views: TPageEnv["views"] = {
    isWorkspaceListLoaded: (route) =>
      route.kind === "workspace-view" ||
      route.kind === "workspace-views" ||
      (rootStore.globalView.currentWorkspaceViews?.length ?? 0) > 0,
    refetchWorkspaceViews: async (workspaceSlug, workspaceId, openViewId, actors) => {
      const { globalView } = rootStore;
      const saved = openViewId ? workspaceViewState(globalView.getViewDetailsById(openViewId)) : undefined;
      // the fetch only adds, so views that are gone from the response are dropped
      await refetchList({ map: globalView.globalViewMap, projectIdOf: (view) => view.workspace }, workspaceId, () =>
        globalView.fetchAllGlobalViews(workspaceSlug)
      );
      if (openViewId) applyOpenWorkspaceView(workspaceSlug, openViewId, saved, actors);
    },
    isProjectListLoaded: (projectId, route) =>
      !!rootStore.projectView.fetchedMap[projectId] ||
      (route.kind === "board" && route.scope === "view" && route.projectId === projectId),
    loadedProjectIds: () =>
      Object.keys(rootStore.projectView.fetchedMap).filter((id) => rootStore.projectView.fetchedMap[id]),
    refetchProjectViews: async (workspaceSlug, projectId, openViewId, actors) => {
      const { projectView } = rootStore;
      const saved = openViewId ? projectViewState(projectView.viewMap[openViewId]) : undefined;
      // the store's own fetch returns nothing and only adds
      await refetchList({ map: projectView.viewMap, projectIdOf: (view) => view.project }, projectId, async () => {
        const list = await viewService.getViews(workspaceSlug, projectId);
        runInAction(() => {
          for (const view of list) set(projectView.viewMap, [view.id], view);
        });
        return list;
      });
      // the user may have moved on meanwhile
      const route = parseRoute(window.location.pathname);
      if (openViewId && route.kind === "board" && route.scope === "view" && route.scopeId === openViewId) {
        applyOpenProjectView(workspaceSlug, projectId, openViewId, saved, actors);
      }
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
