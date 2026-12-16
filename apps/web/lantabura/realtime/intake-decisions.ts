/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure decisions of intake-sync.ts (the Intake page), free of store and DOM access so they can be unit tested.
import { sortBy } from "lodash-es";
import type { TActorId, TIssueTopic } from "./contract";

/** The store's page size: the first request of the page asks for this many. */
export const INTAKE_PAGE_SIZE = 10;
// the server refuses a bigger `per_page`
export const INTAKE_MAX_PAGE_SIZE = 1_000;

/**
 * One request that covers every row this tab has loaded (several pages of the list too), so that a row on a
 * later page is still checked, and that returns the cursor of the page after them.
 */
export const listPageSize = (loaded: number) => Math.min(Math.max(loaded, INTAKE_PAGE_SIZE), INTAKE_MAX_PAGE_SIZE);

/** The fields of an intake item that its row in the list shows, from the server or from the store. */
export type TIntakeRowFields = {
  status?: number | null;
  snoozed_till?: unknown;
  duplicate_to?: string | null;
  issue?: { name?: string; priority?: string | null; label_ids?: readonly string[] | null } | null;
};

/** Equal fingerprints: nothing a row shows has changed. */
export const fingerprintRow = (row: TIntakeRowFields) =>
  JSON.stringify([
    row.status ?? null,
    row.snoozed_till ? String(row.snoozed_till) : null,
    row.duplicate_to ?? null,
    row.issue?.name ?? null,
    row.issue?.priority ?? null,
    sortBy(row.issue?.label_ids ?? []),
  ]);

export type TServerRow = { id: string; fingerprint: string };

export type TListPlan = {
  /** the ids the list holds afterwards, in server order */
  ids: string[];
  /** loaded rows that are not in the list any more (deleted, or moved to another tab or filter) */
  dropped: string[];
  /** rows that are new or look different from what the store has */
  changed: string[];
};

/**
 * Compares the list as the server has it with what the store holds. The response covers every loaded row, so a
 * missing one is gone, except what must stay: the item open in the detail pane keeps its place until its own
 * request says whether it is gone or only has another status (then the page hides it like it does after this
 * tab's own accept or decline).
 */
export const planList = (input: {
  current: readonly string[];
  known: ReadonlyMap<string, string>;
  server: readonly TServerRow[];
  keep: ReadonlySet<string>;
}): TListPlan => {
  const ids = input.server.map((row) => row.id);
  const inServer = new Set(ids);
  const currentSet = new Set(input.current);
  for (const id of input.keep) {
    if (currentSet.has(id) && !inServer.has(id)) ids.push(id);
  }
  const kept = new Set(ids);
  return {
    ids,
    dropped: input.current.filter((id) => !kept.has(id)),
    changed: input.server.filter((row) => input.known.get(row.id) !== row.fingerprint).map((row) => row.id),
  };
};

/**
 * Highlight what someone else (or the same user on another device, which this cannot tell apart from this
 * tab) changed. Without actors this is a catch-up, which names nobody and highlights nothing. Intake writes do
 * not go through the local write log, so this tab's own change is recognised by its actor alone.
 */
export const shouldHighlightRow = (actors: ReadonlySet<TActorId> | undefined, me: string | undefined) =>
  !!actors && actors.size > 0 && Array.from(actors).some((actor) => actor !== me);

/** The topics that refetch a section below the properties of the open item. */
export const SECTION_TOPICS: readonly TIssueTopic[] = ["activity", "comments", "reactions", "attachments"];

export const pickSectionTopics = (topics: Iterable<TIssueTopic>) => {
  const wanted = new Set<TIssueTopic>();
  for (const topic of topics) if (SECTION_TOPICS.includes(topic)) wanted.add(topic);
  return wanted;
};

/** A change of a row, a status or a property of the work item itself. */
export const hasRowTopic = (topics: Iterable<TIssueTopic>) => {
  for (const topic of topics) if (topic === "props") return true;
  return false;
};

/** The item open in the detail pane: the page keeps it in the query string. */
export const openIdFromSearch = (search: string) => new URLSearchParams(search).get("inboxIssueId") || undefined;

/** The person to name when the description of the open item changed. */
export const pickActor = (actors: ReadonlySet<TActorId>, me: string | undefined): TActorId => {
  const list = Array.from(actors);
  return list.find((actor) => actor && actor !== me) ?? list[0] ?? null;
};
