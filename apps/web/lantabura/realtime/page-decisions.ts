/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure decisions of page-core.ts (Your Work, workspace views, view lists), free of store and DOM access.
import { isEqual } from "lodash-es";
import type { TIssueTopic } from "./contract";

// a card changes through `props`; `sub_issues` alone still changes its count of sub work items
const LIST_TOPICS = new Set<TIssueTopic>(["props", "sub_issues"]);

export const hasListTopic = (topics: Iterable<TIssueTopic>) => {
  for (const topic of topics) if (LIST_TOPICS.has(topic)) return true;
  return false;
};

export type TListParams = Record<string, string | boolean>;

// What the per-project list endpoint applies like the page's own query: the rich filters, the sub work item
// toggle and the legacy "mine" conditions of the static views and profile tabs. Pagination, grouping and
// ordering stay out: the endpoint then answers with a flat list.
const LIST_PARAM_KEYS = ["filters", "sub_issue", "assignees", "created_by", "subscriber"] as const;

export const toListParams = (params: Partial<Record<string, string | boolean | undefined>> | undefined) => {
  const result: TListParams = {};
  for (const key of LIST_PARAM_KEYS) {
    const value = params?.[key];
    if (value !== undefined && value !== "") result[key] = value;
  }
  return result;
};

export const groupByProject = <T extends { projectId: string }>(items: readonly T[]) => {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.projectId, [...(groups.get(item.projectId) ?? []), item]);
  return groups;
};

/** More ids than this after a gap: refetching the page is cheaper than asking for them. */
export const MAX_CATCH_UP_IDS = 300;

/**
 * The ids to ask for after missed events: what the list holds (a missing one is gone) plus everything
 * changed meanwhile (which may be new to the list), per project.
 */
export const collectCatchUpIds = (
  loaded: readonly { id: string; projectId: string }[],
  changed: ReadonlyMap<string, readonly string[]>
) => {
  const ids = new Map<string, Set<string>>();
  const add = (projectId: string, id: string) => ids.set(projectId, (ids.get(projectId) ?? new Set()).add(id));
  for (const { id, projectId } of loaded) add(projectId, id);
  for (const [projectId, list] of changed) for (const id of list) add(projectId, id);
  return new Map(Array.from(ids, ([projectId, set]) => [projectId, [...set]]));
};

export const countIds = (ids: ReadonlyMap<string, readonly string[]>) =>
  Array.from(ids.values()).reduce((sum, list) => sum + list.length, 0);

type TFilters = object | null | undefined;

/**
 * The open view (filters, display filters, display properties) changed on the server: show it, unless the
 * user is working with changes of their own that were never saved to the view. Then they keep them and are
 * told ("notify").
 * @param saved the view before the refetch
 * @param next the view now
 * @param current what the page applies
 */
export const decideViewFilters = (input: { saved: TFilters; next: TFilters; current: TFilters }) => {
  const [saved, next, current] = [input.saved ?? {}, input.next ?? {}, input.current ?? {}];
  if (isEqual(saved, next) || isEqual(current, next)) return "keep";
  return isEqual(current, saved) ? "apply" : "notify";
};
