/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// What the Intake sync does to the app, behind one type so the tests can replace all of it. Nothing here calls
// a store fetch: those set `loader`, which swaps the whole page for a skeleton (see project-deps.ts).
import { runInAction, toJS } from "mobx";
import type { TInboxIssue } from "@plane/types";
import type { InboxIssueService } from "@/services/inbox";
import type { RootStore } from "@/store/root.store";
import type { TActorId, TIssueTopic } from "./contract";
import { applyDescription, getDescriptionEditorState, setPendingDescription } from "./description";
import { fingerprintRow } from "./intake-decisions";
import type { TListPlan, TServerRow } from "./intake-decisions";
import type { TSyncItem } from "./scheduler";

/** The list the page shows, as far as this module needs it. */
export type TIntakeListView = {
  /** Changes with the tab, the filters and the sorting: an answer for another key is dropped. */
  key: string;
  /** Loading (first load, filter, page): the load brings the current state anyway. */
  isBusy: boolean;
  ids: string[];
  /** id -> fingerprint of the loaded rows */
  fingerprints: Map<string, string>;
};

export type TIntakeServerList = { rows: TServerRow[]; raw: unknown };

export type TOpenItem = {
  descriptionHtml: string | null | undefined;
  raw: unknown;
};

export type TIntakeSyncDeps = {
  debounceMs?: number;
  retryMs?: number;
  getPathname: () => string;
  getSearch: () => string;
  getWorkspace: () => { id: string; slug: string } | undefined;
  getMe: () => string | undefined;
  /** undefined: the store holds another project, or nothing yet */
  getList: (projectId: string) => TIntakeListView | undefined;
  /** The user is typing the title of the open item. */
  isTitleBusy: () => boolean;
  /** One request for the first `perPage` rows of the page's own query. Throws on failure. */
  fetchList: (workspaceSlug: string, projectId: string, perPage: number) => Promise<TIntakeServerList>;
  /** Patches the list in place. `keepNameOf`: the row whose title the user is typing. */
  applyList: (
    workspaceSlug: string,
    projectId: string,
    list: TIntakeServerList,
    plan: TListPlan,
    keepNameOf: string | undefined
  ) => void;
  /** @returns undefined when the item is gone (or no longer visible to this user). Throws on failure. */
  fetchOpen: (workspaceSlug: string, projectId: string, issueId: string) => Promise<TOpenItem | undefined>;
  /** Patches the open item in place; its description has its own path. */
  applyOpen: (workspaceSlug: string, projectId: string, issueId: string, item: TOpenItem, keepName: boolean) => void;
  /** Takes an item that was deleted elsewhere out of the list; the page then closes its detail pane. */
  dropItem: (projectId: string, issueId: string) => void;
  getDescriptionState: (issueId: string) => {
    storeHtml: string | undefined;
    editorHtml: string | undefined;
    isBusy: boolean;
  };
  applyDescription: (issueId: string, html: string) => void;
  notifyDescription: (issueId: string, html: string, actorId: TActorId) => void;
  clearDescriptionNotice: (issueId: string) => void;
  /** Activity, comments, reactions and attachments of the open item. @returns false when one failed */
  syncSections: (
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    topics: Set<TIssueTopic>
  ) => Promise<boolean>;
  highlight: (issueId: string) => void;
  dispose?: () => void;
};

// loaded on demand: the unit tests import this file without the app's path aliases
let inboxService: InboxIssueService | undefined;
const getInboxService = async () => {
  if (!inboxService) {
    const { InboxIssueService: Service } = await import("@/services/inbox");
    inboxService = new Service();
  }
  return inboxService;
};

// the store loads these itself; `issue-loading` (the open item) does not hold the list back
const LIST_LOADERS = new Set(["init-loading", "mutation-loading", "filter-loading", "pagination-loading"]);

export const createIntakeDeps = (rootStore: RootStore): TIntakeSyncDeps => {
  const inbox = () => rootStore.projectInbox;
  // loaded on demand: the module pulls in the drag and drop library
  let titleInput: { isBusy: () => boolean; dispose: () => void } | undefined;
  let isDisposed = false;
  void (async () => {
    const { watchTitleInput } = await import("./dom-guards");
    if (!isDisposed) titleInput = watchTitleInput();
  })();

  return {
    getPathname: () => window.location.pathname,
    getSearch: () => window.location.search,
    getWorkspace: () => {
      const slug = rootStore.router.workspaceSlug;
      const id = rootStore.workspaceRoot.currentWorkspace?.id;
      return slug && id ? { slug, id } : undefined;
    },
    getMe: () => rootStore.user.data?.id,

    getList: (projectId) => {
      const store = inbox();
      // `inboxFilters` is empty until the page has set the defaults of its tab
      if (
        store.currentInboxProjectId !== projectId ||
        Object.keys(store.inboxFilters ?? {}).length === 0 ||
        !store.inboxIssuePaginationInfo
      ) {
        return undefined;
      }
      const ids = [...store.inboxIssueIds];
      return {
        key: JSON.stringify([store.currentTab, toJS(store.inboxFilters), toJS(store.inboxSorting)]),
        isBusy: LIST_LOADERS.has(store.loader ?? ""),
        ids,
        fingerprints: new Map(
          ids.flatMap((id) => {
            const item = store.inboxIssues[id];
            return item ? [[id, fingerprintRow(item)] as const] : [];
          })
        ),
      };
    },

    isTitleBusy: () => !!titleInput?.isBusy(),

    fetchList: async (workspaceSlug, projectId, perPage) => {
      const store = inbox();
      const service = await getInboxService();
      // the page's own query, only wider: the same filters and sorting, from the first row
      const params = store.inboxIssueQueryParams(
        { ...store.inboxFilters, status: store.inboxFilters?.status },
        store.inboxSorting,
        perPage,
        `${perPage}:0:0`
      );
      const { results, ...paginationInfo } = await service.list(workspaceSlug, projectId, params);
      const rows = (results ?? []).map((row) => ({ id: row.issue.id, fingerprint: fingerprintRow(row) }));
      return { rows, raw: { results: results ?? [], paginationInfo } };
    },

    applyList: (workspaceSlug, projectId, list, plan, keepNameOf) => {
      const store = inbox();
      const { results, paginationInfo } = list.raw as {
        results: TInboxIssue[];
        paginationInfo: NonNullable<typeof store.inboxIssuePaginationInfo>;
      };
      runInAction(() => {
        const name = keepNameOf ? store.inboxIssues[keepNameOf]?.issue?.name : undefined;
        store.createOrUpdateInboxIssue(results, workspaceSlug, projectId);
        if (keepNameOf && name !== undefined && store.inboxIssues[keepNameOf]) {
          store.inboxIssues[keepNameOf].issue.name = name;
        }
        store.inboxIssueIds = plan.ids;
        store.inboxIssuePaginationInfo = paginationInfo;
        for (const id of plan.dropped) delete store.inboxIssues[id];
      });
    },

    fetchOpen: async (workspaceSlug, projectId, issueId) => {
      const service = await getInboxService();
      // not the service's own `retrieve`: it loses the status of an error, and a gone item has to be told apart
      const response = await service
        .get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/inbox-issues/${issueId}/?expand=issue_inbox`)
        .catch((error: { response?: { status?: number } }) => {
          if (error?.response?.status === 404 || error?.response?.status === 403) return undefined;
          throw error;
        });
      const item = response?.data as TInboxIssue | undefined;
      if (!item?.issue?.id) return undefined;
      return { descriptionHtml: item.issue.description_html, raw: item };
    },

    applyOpen: (workspaceSlug, projectId, issueId, item, keepName) => {
      const store = inbox();
      const detail = item.raw as TInboxIssue;
      runInAction(() => {
        const existing = store.inboxIssues[issueId];
        // an item this tab does not hold yet comes with everything; the description editor waits for it
        if (!existing) {
          store.createOrUpdateInboxIssue([detail], workspaceSlug, projectId);
          return;
        }
        // the description has its own path, which never overwrites a busy editor
        const { description_html: _description, ...issue } = detail.issue;
        store.createOrUpdateInboxIssue(
          [{ ...detail, issue: keepName ? { ...issue, name: existing.issue.name } : issue } as TInboxIssue],
          workspaceSlug,
          projectId
        );
      });
    },

    dropItem: (projectId, issueId) => {
      const store = inbox();
      if (store.currentInboxProjectId !== projectId) return;
      runInAction(() => {
        store.inboxIssueIds = store.inboxIssueIds.filter((id) => id !== issueId);
        delete store.inboxIssues[issueId];
        const info = store.inboxIssuePaginationInfo;
        if (info)
          store.inboxIssuePaginationInfo = { ...info, total_results: Math.max(0, (info.total_results ?? 0) - 1) };
      });
    },

    getDescriptionState: (issueId) => {
      const editor = getDescriptionEditorState(issueId);
      return {
        storeHtml: inbox().inboxIssues[issueId]?.issue?.description_html,
        editorHtml: editor.html,
        isBusy: editor.isBusy,
      };
    },
    applyDescription: (issueId, html) => {
      applyDescription(rootStore.issue.issues, issueId, html);
      runInAction(() => {
        const item = inbox().inboxIssues[issueId];
        if (item) item.issue.description_html = html;
      });
    },
    notifyDescription: (issueId, html, actorId) => setPendingDescription(issueId, { html, actorId }),
    clearDescriptionNotice: (issueId) => setPendingDescription(issueId, undefined),

    syncSections: async (workspaceSlug, projectId, issueId, topics) => {
      const { syncSections } = await import("./detail-sync");
      let failed = false;
      const item: TSyncItem = {
        issueId,
        workspaceId: rootStore.workspaceRoot.currentWorkspace?.id ?? "",
        projectId,
        topics,
        actors: new Set(),
        deferred: false,
        attempts: 0,
        queuedAt: 0,
        notBefore: 0,
      };
      await syncSections(
        {
          rootStore,
          workspaceSlug,
          me: rootStore.user.data?.id,
          open: new Map([[issueId, projectId]]),
          related: new Map(),
          retry: () => {
            failed = true;
          },
          isFresh: () => true,
          protectTitle: (_item, server) => server,
        },
        item
      );
      return !failed;
    },

    highlight: (issueId) => {
      // loaded on demand: the module pulls in a stylesheet
      void import("./highlight").then(({ highlightIssue }) => highlightIssue(issueId));
    },

    dispose: () => {
      isDisposed = true;
      titleInput?.dispose();
    },
  };
};
