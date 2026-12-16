/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2: the Intake page follows the server. An intake item is a work item plus an intake row (status,
// snooze, duplicate), and every action on it (create, accept, decline, snooze, duplicate, edit, delete) reaches
// the project as an `issue` event with `props` (see lantabura/STATUS.md for the two that do not). The event only
// says "something in this project changed", so for a burst this does what the page's own load does, without its
// loader: one request for the rows this tab has loaded (the same filters and sorting) patched into the list in
// place, plus, for the item open in the detail pane, one request for the item itself and one per section.
import type { RootStore } from "@/store/root.store";
import type { TActorId, TIssueEvent, TIssueTopic } from "./contract";
import { decideDescription } from "./decisions";
import {
  hasRowTopic,
  listPageSize,
  openIdFromSearch,
  pickActor,
  pickSectionTopics,
  planList,
  SECTION_TOPICS,
  shouldHighlightRow,
} from "./intake-decisions";
import { createIntakeDeps } from "./intake-deps";
import type { TIntakeSyncDeps } from "./intake-deps";
import { createRefetchQueue } from "./project-fetch-queue";
import { parseRoute } from "./route";
import type { TSyncModule } from "./sync-module";

const RETRY_MS = 1_000;

type TPendingItem = { topics: Set<TIssueTopic>; actors: Set<TActorId> };
type TPending = { items: Map<string, TPendingItem>; isCatchUp: boolean };

const emptyPending = (): TPending => ({ items: new Map(), isCatchUp: false });

export const createIntakeSyncCore = (deps: TIntakeSyncDeps): TSyncModule => {
  let pending = emptyPending();
  let isDisposed = false;

  const currentProjectId = () => {
    const route = parseRoute(deps.getPathname());
    return route.kind === "intake" ? route.projectId : undefined;
  };

  const restore = (snapshot: TPending) => {
    for (const [issueId, item] of snapshot.items) {
      const entry = pending.items.get(issueId) ?? { topics: new Set(), actors: new Set() };
      for (const topic of item.topics) entry.topics.add(topic);
      for (const actor of item.actors) entry.actors.add(actor);
      pending.items.set(issueId, entry);
    }
    pending.isCatchUp ||= snapshot.isCatchUp;
  };

  /** The rows this tab has loaded, from the first one, patched in place. */
  const syncList = async (workspaceSlug: string, projectId: string, openId: string | undefined, snapshot: TPending) => {
    const view = deps.getList(projectId);
    if (!view) return;
    const key = view.key;
    const server = await deps.fetchList(workspaceSlug, projectId, listPageSize(view.ids.length));

    // The user moved on, or changed the tab or a filter: the answer belongs to another query. A loading list
    // brings the current state anyway, but loading while this ran means the answer may not fit it.
    const now = deps.getList(projectId);
    if (isDisposed || currentProjectId() !== projectId || now?.key !== key) return;
    if (now.isBusy) throw new Error("intake list changed while loading");

    const plan = planList({
      current: now.ids,
      known: now.fingerprints,
      server: server.rows,
      keep: new Set(openId ? [openId] : []),
    });
    deps.applyList(workspaceSlug, projectId, server, plan, openId && deps.isTitleBusy() ? openId : undefined);

    const me = deps.getMe();
    for (const id of plan.changed) {
      if (shouldHighlightRow(snapshot.items.get(id)?.actors, me)) deps.highlight(id);
    }
  };

  /** The item open in the detail pane: its properties and description, then the sections that changed. */
  const syncOpen = async (workspaceSlug: string, projectId: string, openId: string, snapshot: TPending) => {
    const entry = snapshot.items.get(openId);
    const topics = entry?.topics ?? new Set<TIssueTopic>();
    const isStillOpen = () =>
      !isDisposed && currentProjectId() === projectId && openIdFromSearch(deps.getSearch()) === openId;

    if (snapshot.isCatchUp || hasRowTopic(topics) || topics.has("description")) {
      const item = await deps.fetchOpen(workspaceSlug, projectId, openId);
      if (!isStillOpen()) return;
      if (!item) {
        deps.dropItem(projectId, openId);
        return;
      }

      // read after the request: the user may have typed meanwhile
      const description = deps.getDescriptionState(openId);
      deps.applyOpen(workspaceSlug, projectId, openId, item, deps.isTitleBusy());

      if (snapshot.isCatchUp || topics.has("description")) {
        const actors = entry?.actors ?? new Set<TActorId>();
        const html = item.descriptionHtml || "<p></p>";
        const decision = decideDescription({
          serverHtml: item.descriptionHtml,
          storeHtml: description.storeHtml,
          editorHtml: description.editorHtml,
          isBusy: description.isBusy,
          actors,
          me: deps.getMe(),
          deferred: false,
        });
        if (decision === "apply") deps.applyDescription(openId, html);
        else if (decision === "notify") deps.notifyDescription(openId, html, pickActor(actors, deps.getMe()));
        else deps.clearDescriptionNotice(openId);
      }
    }

    const sections = snapshot.isCatchUp ? new Set(SECTION_TOPICS) : pickSectionTopics(topics);
    if (sections.size === 0 || !isStillOpen()) return;
    if (!(await deps.syncSections(workspaceSlug, projectId, openId, sections))) {
      throw new Error("intake sections failed");
    }
  };

  const run = async () => {
    const workspace = deps.getWorkspace();
    const projectId = currentProjectId();
    if (isDisposed || !workspace || !projectId) {
      // nothing is shown that could be patched; the page loads its own state when it opens
      pending = emptyPending();
      return;
    }
    const view = deps.getList(projectId);
    if (!view) {
      pending = emptyPending();
      return;
    }
    // thrown, so that the queue tries again soon
    if (view.isBusy) throw new Error("intake list is loading");

    const snapshot = pending;
    pending = emptyPending();
    const wantsList =
      snapshot.isCatchUp || Array.from(snapshot.items.values()).some((item) => hasRowTopic(item.topics));
    const openId = openIdFromSearch(deps.getSearch());
    const wantsOpen = !!openId && (snapshot.isCatchUp || snapshot.items.has(openId));
    if (!wantsList && !wantsOpen) return;

    const results = await Promise.allSettled([
      wantsList ? syncList(workspace.slug, projectId, openId, snapshot) : undefined,
      wantsOpen ? syncOpen(workspace.slug, projectId, openId, snapshot) : undefined,
    ]);
    const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failed) {
      // asked again with the same facts, so nothing a failed part was to show is lost
      restore(snapshot);
      throw failed.reason;
    }
  };

  const queue = createRefetchQueue({ run, debounceMs: deps.debounceMs, retryMs: deps.retryMs ?? RETRY_MS });

  return {
    onEntity: () => false,

    onIssue: (event: TIssueEvent) => {
      if (isDisposed || event.w !== deps.getWorkspace()?.id || currentProjectId() !== event.p) return;
      for (const item of event.items) {
        const entry = pending.items.get(item.i) ?? { topics: new Set<TIssueTopic>(), actors: new Set<TActorId>() };
        for (const topic of item.t) entry.topics.add(topic);
        for (const actor of item.a) entry.actors.add(actor);
        pending.items.set(item.i, entry);
      }
      queue.request();
    },

    catchUp: () => {
      if (isDisposed || !currentProjectId()) return;
      pending.isCatchUp = true;
      queue.request();
    },

    dispose: () => {
      isDisposed = true;
      queue.dispose();
      pending = emptyPending();
      deps.dispose?.();
    },
  };
};

/** @param deps replaces parts of the store and DOM access, for tests */
export const createIntakeSync = (rootStore: RootStore, deps: Partial<TIntakeSyncDeps> = {}): TSyncModule =>
  createIntakeSyncCore({ ...createIntakeDeps(rootStore), ...deps });
