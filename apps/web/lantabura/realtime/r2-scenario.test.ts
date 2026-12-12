/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The reproduction of the R2 bug: A creates the state "QA" and moves a card into it, B's board is grouped
// by state. Before entity sync B's state list never learned about "QA", so the card sat in a column that
// was not rendered and vanished from the board until a reload.
import { sortBy } from "lodash-es";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TIssue } from "@plane/types";
import { applyBoardResults } from "./board-sync";
import type { TBoardStore } from "./board-sync";
import { createEntitySync, routeEntityEvent } from "./entity-sync";
import type { TEntityAdapter, TEntityAdapters } from "./entity-sync";

const OLD = "2020-01-01T00:00:00Z";
const issue = (id: string, state_id: string, sort_order = 1) =>
  ({ id, state_id, sort_order, project_id: "p1", parent_id: null, created_at: OLD }) as TIssue;

/** B's tab: the store's state list decides which columns exist, groupedIssueIds decides what is in them. */
const setupBoardOfB = () => {
  const issuesMap: Record<string, TIssue> = { c: issue("c", "backlog"), d: issue("d", "todo") };
  const grouped: Record<string, string[]> = { backlog: ["c"], todo: ["d"] };
  const counts: Record<string, number> = { all: 2, backlog: 1, todo: 1 };
  const serverStates = ["backlog", "todo"];
  const storeStates = new Set(serverStates);

  const store = {
    groupedIssueIds: grouped,
    groupBy: "state",
    orderBy: "sort_order",
    orderByKey: "sort_order",
    issueGroupKey: "state_id",
    getArrayStringArray: (_issue: object, value: string | null) => [value ?? "None"].flat(),
    issuesSortWithOrderBy: (ids: string[]) => sortBy(ids, (id) => issuesMap[id].sort_order),
    accumulateIssueUpdates: (acc: Record<string, string>, [groupId]: string[], action: string) => {
      for (const key of [groupId, "all"]) acc[key] = action;
    },
    updateIssueCount: (acc: Record<string, string>) => {
      for (const [key, action] of Object.entries(acc)) counts[key] = (counts[key] ?? 0) + (action === "ADD" ? 1 : -1);
    },
    getGroupIssueCount: (groupId?: string) => counts[groupId ?? "all"],
  } as unknown as TBoardStore;

  const stateAdapter: TEntityAdapter = {
    isLoaded: () => true,
    isKnown: (_projectId, id) => storeStates.has(id),
    loadedProjectIds: () => ["p1"],
    refetch: vi.fn(async () => {
      for (const id of serverStates) storeStates.add(id);
    }),
  };
  const idle: TEntityAdapter = {
    isLoaded: () => false,
    isKnown: () => true,
    loadedProjectIds: () => [],
    refetch: vi.fn(async () => undefined),
  };
  const sync = createEntitySync({
    adapters: { state: stateAdapter, label: idle, cycle: idle, module: idle, member: idle } as TEntityAdapters,
    getWorkspaceSlug: () => "ws",
  });

  /** what B sees: only the cards in columns the state list has */
  const visibleCards = () => [...storeStates].flatMap((stateId) => grouped[stateId] ?? []).sort();

  // A created "qa" on the server
  serverStates.push("qa");

  const applyIssueEvent = (withReferenceCheck: boolean) =>
    applyBoardResults(
      {
        store,
        issues: {
          issuesMap,
          addIssue: (list: TIssue[]) => {
            for (const entry of list) issuesMap[entry.id] = { ...issuesMap[entry.id], ...entry };
          },
        },
        allIssuesKey: "all",
        scope: {},
        showSubIssues: true,
        me: "b",
        highlight: vi.fn(),
        onApplied: withReferenceCheck ? sync.checkReferences : undefined,
      },
      [{ issueId: "c", actors: new Set(["a"]), deferred: false }],
      [issue("c", "qa")]
    );

  return { grouped, visibleCards, sync, stateAdapter, applyIssueEvent, storeStates };
};

describe("B's board when A moves a card into a state B has never seen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reproduces the bug: without a refetch of the states the card is gone from the screen", async () => {
    const board = setupBoardOfB();
    board.applyIssueEvent(false);
    await vi.advanceTimersByTimeAsync(10_000);
    // it is in the store, in a column nobody renders
    expect(board.grouped.qa).toEqual(["c"]);
    expect(board.visibleCards()).toEqual(["d"]);
  });

  it("shows the QA column and the card once the entity event is handled", async () => {
    const board = setupBoardOfB();
    board.applyIssueEvent(true);
    expect(board.visibleCards()).toEqual(["d"]);

    expect(routeEntityEvent({ v: 1, w: "w1", p: "p1", e: "state", ids: ["qa"], a: ["a"] }, "w1", board.sync)).toBe(
      true
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(board.stateAdapter.refetch).toHaveBeenCalledTimes(1);
    expect(board.visibleCards()).toEqual(["c", "d"]);
  });

  it("shows it although the entity event was dropped: the unknown state id on the card is enough", async () => {
    const board = setupBoardOfB();
    board.applyIssueEvent(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(board.stateAdapter.refetch).toHaveBeenCalledTimes(1);
    expect(board.visibleCards()).toEqual(["c", "d"]);
  });

  it("makes one request when both the entity event and the work item event arrive", async () => {
    const board = setupBoardOfB();
    board.applyIssueEvent(true);
    routeEntityEvent({ v: 1, w: "w1", p: "p1", e: "state", ids: ["qa"], a: ["a"] }, "w1", board.sync);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(board.stateAdapter.refetch).toHaveBeenCalledTimes(1);
  });

  it("ignores entity events of other workspaces and of kinds for a later phase", () => {
    const board = setupBoardOfB();
    expect(routeEntityEvent({ v: 1, w: "other", p: "p1", e: "state", ids: [], a: [] }, "w1", board.sync)).toBe(false);
    for (const e of ["view", "page", "estimate", "project"]) {
      expect(routeEntityEvent({ v: 1, w: "w1", p: "p1", e, ids: [], a: [] }, "w1", board.sync)).toBe(false);
    }
    expect(routeEntityEvent({ v: 1, w: "w1", p: null, e: "state", ids: [], a: [] }, "w1", board.sync)).toBe(false);
  });
});
