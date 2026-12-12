/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Applies the server state of changed work items to the board that is on screen, without refetching it.
import { get, set } from "lodash-es";
import { runInAction } from "mobx";
import type { TIssue } from "@plane/types";
import type { EIssueGroupedAction, BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import type { IIssueStore } from "@/store/issue/issue.store";
import type { TActorId } from "./contract";
import {
  belongsToLaterPage,
  buildTargetPaths,
  diffPaths,
  findPaths,
  hasCardChange,
  isPartiallyLoaded,
  matchesScope,
  shouldHighlight,
} from "./decisions";
import type { TPath } from "./decisions";

export type TBoardStore = Pick<
  BaseIssuesStore,
  | "groupedIssueIds"
  | "groupBy"
  | "subGroupBy"
  | "orderBy"
  | "orderByKey"
  | "issueGroupKey"
  | "issueSubGroupKey"
  | "getArrayStringArray"
  | "issuesSortWithOrderBy"
  | "accumulateIssueUpdates"
  | "updateIssueCount"
  | "getGroupIssueCount"
>;

export type TBoardChange = { issueId: string; actors: ReadonlySet<TActorId>; deferred: boolean };

type TContext = {
  store: TBoardStore;
  issues: Pick<IIssueStore, "issuesMap" | "addIssue">;
  allIssuesKey: string;
  scope: { cycleId?: string; moduleId?: string };
  /** the "show sub work items" display filter */
  showSubIssues: boolean;
  me: string | undefined;
  highlight: (issueId: string) => void;
  /** Called with the server state of every work item that is applied, to check what it refers to. */
  onApplied?: (issue: TIssue) => void;
};

// a work item this young is new to everyone, not just missing from the loaded pages
const NEW_ISSUE_MS = 2 * 60 * 1000;

const ADD = "ADD" as EIssueGroupedAction.ADD;
const DELETE = "DELETE" as EIssueGroupedAction.DELETE;

const idsAt = (store: TBoardStore, path: TPath): string[] => get(store.groupedIssueIds, path) ?? [];

const countAt = ({ store, allIssuesKey }: TContext, [groupId, subGroupId]: TPath) =>
  store.getGroupIssueCount(groupId === allIssuesKey ? undefined : groupId, subGroupId, false);

const targetPaths = (context: TContext, issue: TIssue) => {
  const { store, allIssuesKey, showSubIssues } = context;
  // same rule as BaseIssuesStore.updateIssueList
  if (issue.parent_id && !showSubIssues) return [];

  const { issueGroupKey, issueSubGroupKey } = store;
  const values = (key: keyof TIssue, groupBy: TBoardStore["groupBy"]) =>
    store.getArrayStringArray(issue, issue[key] as string | string[] | null, groupBy);

  return buildTargetPaths(
    allIssuesKey,
    issueGroupKey ? values(issueGroupKey, store.groupBy) : undefined,
    issueGroupKey && issueSubGroupKey ? values(issueSubGroupKey, store.subGroupBy) : undefined
  );
};

const move = (store: TBoardStore, issueId: string, change: { add: TPath[]; remove: TPath[] }) => {
  const grouped = store.groupedIssueIds;
  if (!grouped) return;
  const counts: Record<string, EIssueGroupedAction> = {};

  for (const path of change.remove) {
    set(
      grouped,
      path,
      idsAt(store, path).filter((id) => id !== issueId)
    );
    store.accumulateIssueUpdates(counts, path, DELETE);
  }
  for (const path of change.add) {
    set(grouped, path, store.issuesSortWithOrderBy([...idsAt(store, path), issueId], store.orderBy));
    store.accumulateIssueUpdates(counts, path, ADD);
  }
  store.updateIssueCount(counts);
};

/** @returns true when the counts of the board may be off now, see `applyBoardResults` */
const upsert = (context: TContext, change: TBoardChange, server: TIssue, isPartial: boolean) => {
  const { store, issues } = context;
  const previous = issues.issuesMap[change.issueId] ? { ...issues.issuesMap[change.issueId] } : undefined;
  issues.addIssue([server]);
  const issue = issues.issuesMap[change.issueId];

  // compare with where the card really is: issuesMap may already hold newer values from another fetch
  const actual = findPaths(store.groupedIssueIds, change.issueId);
  const paths = diffPaths(actual, targetPaths(context, issue));

  const isYoung = Date.now() - new Date(issue.created_at).getTime() <= NEW_ISSUE_MS;
  if (actual.length === 0 && !isYoung) {
    paths.add = paths.add.filter(
      (path) =>
        !belongsToLaterPage(
          store.issuesSortWithOrderBy([...idsAt(store, path), change.issueId], store.orderBy),
          change.issueId,
          countAt(context, path)
        )
    );
  }
  move(store, change.issueId, paths);

  const sortKey = store.orderByKey;
  if (sortKey && String(previous?.[sortKey] ?? "") !== String(issue[sortKey] ?? "")) {
    for (const path of paths.keep) {
      set(store.groupedIssueIds as object, path, store.issuesSortWithOrderBy(idsAt(store, path), store.orderBy));
    }
  }

  const isOnBoard = paths.add.length + paths.keep.length > 0;
  const changed = paths.add.length > 0 || paths.remove.length > 0 || hasCardChange(previous, issue);
  if (isOnBoard && shouldHighlight({ ...change, me: context.me, changed })) context.highlight(change.issueId);

  // A card that was not loaded may have come from, or be going to, a page this tab does not have. Its old
  // group is unknown, so the counts cannot be patched. That includes a young one: it may have been created
  // before this board was loaded.
  if (actual.length > 0 || !isPartial) return false;
  const isSameGroup =
    !!previous && JSON.stringify(targetPaths(context, previous)) === JSON.stringify(targetPaths(context, issue));
  return !isSameGroup;
};

/**
 * @param results the changed ids that still match the board query; a missing id was deleted, archived or
 * no longer passes the filters
 * @returns true when the group counts may be wrong: the board only holds some of its pages and a change
 * concerned a work item that is not loaded, so where it was counted before is unknown. Ask the server.
 */
export const applyBoardResults = (context: TContext, changes: TBoardChange[], results: TIssue[]) => {
  const { store, issues, scope } = context;
  const byId = new Map(results.map((issue) => [issue.id, issue]));
  let countsUncertain = false;

  runInAction(() => {
    const isPartial = isPartiallyLoaded(store.groupedIssueIds, (path) => countAt(context, path));
    for (const change of changes) {
      if (!store.groupedIssueIds) return;
      const server = byId.get(change.issueId);

      if (server && matchesScope(server, scope)) {
        countsUncertain = upsert(context, change, server, isPartial) || countsUncertain;
        context.onApplied?.(server);
        continue;
      }
      // removed from the list only: the work item stays in issuesMap for an open peek view
      const paths = findPaths(store.groupedIssueIds, change.issueId);
      move(store, change.issueId, { add: [], remove: paths });
      if (paths.length === 0 && isPartial) countsUncertain = true;
      // left this cycle or module
      if (server) {
        issues.addIssue([server]);
        context.onApplied?.(server);
      }
    }
  });
  return countsUncertain;
};
