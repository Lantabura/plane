/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure decisions of the sync modules, kept free of store and DOM access so they can be unit tested.
import { sortBy } from "lodash-es";
import type { TIssue } from "@plane/types";
import type { TActorId } from "./contract";

/**
 * Merge a freshly fetched id list into the one in the store, without undoing what this tab did while
 * the request was running.
 * @param before ids in the store when the request started
 * @param current ids in the store when the response arrived
 * @param server ids in the response
 * @param keep ids that must not be removed (e.g. a comment that is being edited)
 */
export const reconcileIds = (
  before: readonly string[],
  current: readonly string[],
  server: readonly string[],
  keep: (id: string) => boolean = () => false
) => {
  const beforeSet = new Set(before);
  const currentSet = new Set(current);
  const serverSet = new Set(server);

  const fromServer = server.filter((id) => !(beforeSet.has(id) && !currentSet.has(id)));
  const local = current.filter((id) => !serverSet.has(id) && (!beforeSet.has(id) || keep(id)));
  const ids = [...fromServer, ...local];
  const idSet = new Set(ids);

  return { ids, removed: current.filter((id) => !idSet.has(id)) };
};

/** Path of an id list inside `groupedIssueIds`: `[group]` or `[group, subGroup]`. */
export type TPath = string[];

export const findPaths = (grouped: object | undefined, issueId: string): TPath[] => {
  const paths: TPath[] = [];
  for (const [groupId, value] of Object.entries(grouped ?? {})) {
    if (Array.isArray(value)) {
      if (value.includes(issueId)) paths.push([groupId]);
      continue;
    }
    for (const [subGroupId, ids] of Object.entries((value ?? {}) as Record<string, unknown>)) {
      if (Array.isArray(ids) && ids.includes(issueId)) paths.push([groupId, subGroupId]);
    }
  }
  return paths;
};

/** Every work item on the board, whatever its grouping. */
export const collectIds = (grouped: object | undefined): string[] => {
  const ids = new Set<string>();
  for (const value of Object.values(grouped ?? {})) {
    const lists = Array.isArray(value) ? [value] : Object.values((value ?? {}) as Record<string, unknown>);
    for (const list of lists) if (Array.isArray(list)) for (const id of list as string[]) ids.add(id);
  }
  return [...ids];
};

export const chunk = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

export const buildTargetPaths = (
  allIssuesKey: string,
  groupValues: string[] | undefined,
  subGroupValues: string[] | undefined
): TPath[] => {
  if (!groupValues) return [[allIssuesKey]];
  if (!subGroupValues) return groupValues.map((groupId) => [groupId]);
  return groupValues.flatMap((groupId) => subGroupValues.map((subGroupId) => [groupId, subGroupId]));
};

const pathKey = (path: TPath) => JSON.stringify(path);

export const diffPaths = (actual: TPath[], target: TPath[]) => {
  const actualKeys = new Set(actual.map(pathKey));
  const targetKeys = new Set(target.map(pathKey));
  return {
    add: target.filter((path) => !actualKeys.has(pathKey(path))),
    keep: target.filter((path) => actualKeys.has(pathKey(path))),
    remove: actual.filter((path) => !targetKeys.has(pathKey(path))),
  };
};

/** Is part of the board still on the server? True when some list holds fewer ids than its count says. */
export const isPartiallyLoaded = (
  grouped: object | undefined,
  /** count of the list at `[group]` or `[group, subGroup]`, as the store has it */
  countAt: (path: TPath) => number | undefined
) => {
  const isShort = (path: TPath, ids: unknown) => Array.isArray(ids) && (countAt(path) ?? 0) > ids.length;
  return Object.entries(grouped ?? {}).some(([groupId, value]) =>
    Array.isArray(value)
      ? isShort([groupId], value)
      : Object.entries((value ?? {}) as Record<string, unknown>).some(([subGroupId, ids]) =>
          isShort([groupId, subGroupId], ids)
        )
  );
};

/**
 * Counts from a fresh request win. A group the response leaves out has no work items left. Keys follow
 * `groupedIssueCount` of the store.
 */
export const mergeCounts = (current: Record<string, number>, fresh: Record<string, number>) => ({
  ...Object.fromEntries(Object.keys(current).map((key) => [key, 0])),
  ...fresh,
});

/** A card that sorts behind everything loaded of a partly loaded list belongs to a page not fetched yet. */
export const belongsToLaterPage = (
  sortedWithCandidate: readonly string[],
  candidateId: string,
  totalCount: number | undefined
) => (totalCount ?? 0) > sortedWithCandidate.length - 1 && sortedWithCandidate.at(-1) === candidateId;

export const matchesScope = (
  issue: Pick<TIssue, "cycle_id" | "module_ids">,
  scope: { cycleId?: string; moduleId?: string }
) =>
  (!scope.cycleId || issue.cycle_id === scope.cycleId) &&
  (!scope.moduleId || !!issue.module_ids?.includes(scope.moduleId));

const VALUE_KEYS = [
  "name",
  "state_id",
  "priority",
  "cycle_id",
  "parent_id",
  "estimate_point",
  "start_date",
  "target_date",
  "sort_order",
  "archived_at",
] as const;
const LIST_KEYS = ["assignee_ids", "label_ids", "module_ids"] as const;
const COUNT_KEYS = ["sub_issues_count", "attachment_count", "link_count"] as const;

const sortedList = (value: string[] | null | undefined) => sortBy(value ?? []).join();

/** Did anything visible on a card change? */
export const hasCardChange = (previous: Partial<TIssue> | undefined, next: Partial<TIssue>) => {
  if (!previous) return true;
  return (
    VALUE_KEYS.some((key) => (previous[key] ?? null) !== (next[key] ?? null)) ||
    LIST_KEYS.some((key) => sortedList(previous[key]) !== sortedList(next[key])) ||
    COUNT_KEYS.some((key) => (previous[key] ?? 0) !== (next[key] ?? 0))
  );
};

export const isOnlyActor = (actors: ReadonlySet<TActorId>, me: string | undefined) =>
  actors.size > 0 && Array.from(actors).every((actor) => actor === me);

/**
 * Highlight changes made by someone else, or by me on another device. My own change in this tab is the
 * one that was held back by the local-write rule.
 */
export const shouldHighlight = (change: {
  actors: ReadonlySet<TActorId>;
  me: string | undefined;
  deferred: boolean;
  changed: boolean;
}) => change.changed && change.actors.size > 0 && !(change.deferred && isOnlyActor(change.actors, change.me));

const normalizeHtml = (html: string | null | undefined) => html?.trim() || "<p></p>";

export type TDescriptionDecision = "ignore" | "apply" | "notify";

export const decideDescription = (input: {
  serverHtml: string | null | undefined;
  storeHtml: string | undefined;
  /** content of the mounted editor, if any */
  editorHtml: string | undefined;
  /** the editor is focused or holds unsaved changes */
  isBusy: boolean;
  actors: ReadonlySet<TActorId>;
  me: string | undefined;
  deferred: boolean;
}): TDescriptionDecision => {
  // the echo of this tab's own save
  if (input.deferred && isOnlyActor(input.actors, input.me)) return "ignore";

  const server = normalizeHtml(input.serverHtml);
  if (input.editorHtml !== undefined && normalizeHtml(input.editorHtml) === server) return "ignore";

  const isInStore = input.storeHtml !== undefined && normalizeHtml(input.storeHtml) === server;
  // without actors this is a catch-up: only act if the server really has something new
  if (isInStore && (input.actors.size === 0 || input.isBusy)) return "ignore";

  return input.isBusy ? "notify" : "apply";
};

/**
 * Notifications that disappeared on another device (archived, snoozed). Only meaningful when the
 * response is the complete listing.
 */
export const staleNotificationIds = (input: {
  before: readonly string[];
  response: readonly string[];
  isComplete: boolean;
  selectedId: string | undefined;
}) => {
  if (!input.isComplete) return [];
  const response = new Set(input.response);
  return input.before.filter((id) => !response.has(id) && id !== input.selectedId);
};
