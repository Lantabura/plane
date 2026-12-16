/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Keeps the project lists a work item refers to (states, labels, cycles, modules, members, estimates) up to date.
// An `entity` event or a work item that mentions an unknown id refetches the whole list of that project,
// but only if this tab has loaded that list before. Pure: the stores sit behind `TEntityAdapter`.
import type { TIssue } from "@plane/types";
import type { TEntityEvent } from "./contract";

export const ENTITY_KINDS = ["state", "label", "cycle", "module", "member", "estimate"] as const;

export type TEntityKind = (typeof ENTITY_KINDS)[number];

/** What the properties of a work item name: loaded for a peek outside its project. */
export const PEEK_KINDS: readonly TEntityKind[] = ["state", "label", "cycle", "module", "member"];

/** `e` of an entity event -> the project list it refreshes. view, page and project are handled elsewhere. */
export const toEntityKind = (event: string): TEntityKind | undefined =>
  (ENTITY_KINDS as readonly string[]).includes(event) ? (event as TEntityKind) : undefined;

export type TEntityAdapter = {
  /** This tab has this project's list: only then is a refetch worth it. */
  isLoaded: (projectId: string) => boolean;
  /** Is the id in the loaded list? Only meaningful while `isLoaded`. */
  isKnown: (projectId: string, id: string) => boolean;
  loadedProjectIds: () => string[];
  /** Fetches the whole list, replaces what the store holds and drops what is gone. Throws on failure. */
  refetch: (workspaceSlug: string, projectId: string) => Promise<void>;
};

export type TEntityAdapters = Record<TEntityKind, TEntityAdapter>;

export const ENTITY_DEBOUNCE_MS = 300;
const RETRY_MS = 2_000;
const MAX_FAILURES = 3;

type TKeyState = {
  timer: ReturnType<typeof setTimeout> | undefined;
  isRunning: boolean;
  /** asked again while a request was in flight: one more request follows */
  isDirty: boolean;
  failures: number;
  /** ids from the work items that triggered the request, to check afterwards */
  unknown: Set<string>;
};

const keyOf = (kind: TEntityKind, projectId: string) => `${kind}:${projectId}`;

/** The ids a work item refers to, per kind. */
export const getReferences = (issue: Partial<TIssue>): Record<TEntityKind, string[]> => ({
  state: issue.state_id ? [issue.state_id] : [],
  label: issue.label_ids ?? [],
  cycle: issue.cycle_id ? [issue.cycle_id] : [],
  module: issue.module_ids ?? [],
  member: issue.assignee_ids ?? [],
  // a work item names an estimate point, not the estimate: no safety net for estimates
  estimate: [],
});

/** @returns kind -> ids missing from the loaded list; kinds that are not loaded are left out */
export const findUnknownReferences = (
  issue: Partial<TIssue>,
  adapters: TEntityAdapters
): Partial<Record<TEntityKind, string[]>> => {
  const projectId = issue.project_id;
  const unknown: Partial<Record<TEntityKind, string[]>> = {};
  if (!projectId) return unknown;

  for (const [kind, ids] of Object.entries(getReferences(issue)) as [TEntityKind, string[]][]) {
    const adapter = adapters[kind];
    if (ids.length === 0 || !adapter.isLoaded(projectId)) continue;
    const missing = ids.filter((id) => !adapter.isKnown(projectId, id));
    if (missing.length > 0) unknown[kind] = missing;
  }
  return unknown;
};

export type TEntitySyncOptions = {
  adapters: TEntityAdapters;
  getWorkspaceSlug: () => string | undefined;
  debounceMs?: number;
};

/**
 * Per (kind, project): debounced, at most one request in flight and one trailing request behind it.
 */
export const createEntitySync = ({
  adapters,
  getWorkspaceSlug,
  debounceMs = ENTITY_DEBOUNCE_MS,
}: TEntitySyncOptions) => {
  const states = new Map<string, TKeyState>();
  // ids a refetch did not bring up: do not ask again for them until an entity event says something changed
  const confirmedMissing = new Map<string, Set<string>>();
  // first loads in flight (ensureLoaded), per kind and project
  const loading = new Set<string>();
  let isDisposed = false;

  const stateOf = (key: string) => {
    let state = states.get(key);
    if (!state) {
      state = { timer: undefined, isRunning: false, isDirty: false, failures: 0, unknown: new Set() };
      states.set(key, state);
    }
    return state;
  };

  const schedule = (kind: TEntityKind, projectId: string, delayMs = debounceMs) => {
    if (isDisposed) return;
    const state = stateOf(keyOf(kind, projectId));
    if (state.isRunning) {
      state.isDirty = true;
      return;
    }
    if (state.timer !== undefined) return;
    state.timer = setTimeout(() => void run(kind, projectId), delayMs);
  };

  const markUnknown = (kind: TEntityKind, projectId: string, ids: string[]) => {
    const key = keyOf(kind, projectId);
    const missing = confirmedMissing.get(key);
    const fresh = ids.filter((id) => !missing?.has(id));
    if (fresh.length === 0) return;
    const state = stateOf(key);
    for (const id of fresh) state.unknown.add(id);
    schedule(kind, projectId);
  };

  /** Ids that are still not in the list after a refetch do not exist (any more): stop asking about them. */
  const conclude = (kind: TEntityKind, projectId: string, asked: Set<string>) => {
    const key = keyOf(kind, projectId);
    for (const id of asked) {
      if (adapters[kind].isKnown(projectId, id)) continue;
      const missing = confirmedMissing.get(key) ?? new Set<string>();
      missing.add(id);
      confirmedMissing.set(key, missing);
    }
  };

  const run = async (kind: TEntityKind, projectId: string) => {
    const state = stateOf(keyOf(kind, projectId));
    state.timer = undefined;
    const workspaceSlug = getWorkspaceSlug();
    const adapter = adapters[kind];
    if (isDisposed || !workspaceSlug || !adapter.isLoaded(projectId)) {
      state.unknown.clear();
      return;
    }

    // ids that arrive while the request runs belong to the trailing one
    const asked = new Set(state.unknown);
    state.unknown.clear();
    state.isRunning = true;
    let retryMs: number | undefined;
    try {
      await adapter.refetch(workspaceSlug, projectId);
      state.failures = 0;
      conclude(kind, projectId, asked);
    } catch (error) {
      console.debug("[realtime] entity refetch failed", kind, error);
      state.failures += 1;
      for (const id of asked) state.unknown.add(id);
      if (state.failures < MAX_FAILURES) retryMs = RETRY_MS * state.failures;
      else {
        state.failures = 0;
        state.unknown.clear();
      }
    } finally {
      state.isRunning = false;
    }

    if (retryMs !== undefined) schedule(kind, projectId, retryMs);
    else if (state.isDirty) schedule(kind, projectId);
    state.isDirty = false;
  };

  return {
    /**
     * Loads the lists of a project this tab never fetched: a peek opened outside its project (Home, Your
     * Work) shows label ids and no cycle or module otherwise. Once loaded, the lists follow events.
     */
    ensureLoaded: (projectId: string, kinds: readonly TEntityKind[] = PEEK_KINDS) => {
      const workspaceSlug = getWorkspaceSlug();
      if (isDisposed || !workspaceSlug) return;
      for (const kind of kinds) {
        const key = keyOf(kind, projectId);
        if (adapters[kind].isLoaded(projectId) || loading.has(key)) continue;
        loading.add(key);
        void adapters[kind]
          .refetch(workspaceSlug, projectId)
          .catch((error: unknown) => console.debug("[realtime] first load failed", kind, error))
          .finally(() => loading.delete(key));
      }
    },

    /** An entity event: something in this list changed. */
    request: (kind: TEntityKind, projectId: string) => {
      if (!adapters[kind].isLoaded(projectId)) return;
      confirmedMissing.delete(keyOf(kind, projectId));
      schedule(kind, projectId);
    },

    /**
     * A work item that was just applied to a store may mention ids the loaded lists do not have: an
     * entity event can arrive late or get lost.
     */
    checkReferences: (issue: Partial<TIssue>) => {
      const projectId = issue.project_id;
      if (!projectId) return;
      for (const [kind, ids] of Object.entries(findUnknownReferences(issue, adapters)) as [TEntityKind, string[]][]) {
        markUnknown(kind, projectId, ids);
      }
    },

    /** After missed events: every list this tab has loaded may be out of date. */
    refreshAll: () => {
      for (const kind of ENTITY_KINDS) {
        for (const projectId of adapters[kind].loadedProjectIds()) {
          confirmedMissing.delete(keyOf(kind, projectId));
          schedule(kind, projectId);
        }
      }
    },

    dispose: () => {
      isDisposed = true;
      for (const state of states.values()) if (state.timer !== undefined) clearTimeout(state.timer);
      states.clear();
    },
  };
};

export type TEntitySync = ReturnType<typeof createEntitySync>;

/** @returns false for events that are not for this workspace or not handled in this phase */
export const routeEntityEvent = (
  event: TEntityEvent,
  workspaceId: string | undefined,
  sync: Pick<TEntitySync, "request">
) => {
  const kind = toEntityKind(event.e);
  // views, pages and projects: project-sync.ts and page-sync.ts
  if (event.w !== workspaceId || !kind || !event.p) return false;
  sync.request(kind, event.p);
  return true;
};
