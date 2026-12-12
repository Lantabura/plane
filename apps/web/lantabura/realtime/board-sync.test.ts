/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TIssue } from "@plane/types";
import { applyBoardResults } from "./board-sync";
import type { TBoardStore } from "./board-sync";

const OLD = "2020-01-01T00:00:00Z";

const issue = (id: string, extra: Partial<TIssue> = {}) =>
  ({ id, state_id: "todo", sort_order: 1, parent_id: null, created_at: OLD, ...extra }) as TIssue;

/** Stands in for BaseIssuesStore, grouped by state and ordered manually. */
const setup = (issues: TIssue[], grouped: Record<string, string[]>, counts: Record<string, number> = {}) => {
  const issuesMap: Record<string, TIssue> = Object.fromEntries(issues.map((entry) => [entry.id, entry]));
  const groupedIssueCount: Record<string, number> = {
    all: Object.values(grouped).flat().length,
    ...Object.fromEntries(Object.entries(grouped).map(([key, ids]) => [key, ids.length])),
    ...counts,
  };

  const store = {
    groupedIssueIds: grouped,
    groupBy: "state",
    subGroupBy: undefined,
    orderBy: "sort_order",
    orderByKey: "sort_order",
    issueGroupKey: "state_id",
    issueSubGroupKey: undefined,
    getArrayStringArray: (_issue: object, value: string | string[] | null) => [value ?? "None"].flat(),
    issuesSortWithOrderBy: (ids: string[]) => sortBy(ids, (id) => issuesMap[id].sort_order),
    accumulateIssueUpdates: (acc: Record<string, string>, [groupId]: string[], action: string) => {
      for (const key of [groupId, "all"]) {
        if (acc[key] && acc[key] !== action) delete acc[key];
        else acc[key] = action;
      }
    },
    updateIssueCount: (acc: Record<string, string>) => {
      for (const [key, action] of Object.entries(acc)) {
        groupedIssueCount[key] = (groupedIssueCount[key] ?? 0) + (action === "ADD" ? 1 : -1);
      }
    },
    getGroupIssueCount: (groupId?: string) => groupedIssueCount[groupId ?? "all"],
  } as unknown as TBoardStore;

  const highlight = vi.fn();
  const context = {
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
    me: "me",
    highlight,
  } as Parameters<typeof applyBoardResults>[0];
  const apply = (id: string, results: TIssue[], scope = {}) =>
    applyBoardResults({ ...context, scope }, [{ issueId: id, actors: new Set(["other"]), deferred: false }], results);
  const applied: TIssue[] = [];
  context.onApplied = (entry: TIssue) => applied.push(entry);

  return { grouped, groupedIssueCount, issuesMap, highlight, apply, context, applied };
};

describe("applyBoardResults", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves a card between columns and highlights it", () => {
    const board = setup([issue("a"), issue("b", { state_id: "done", sort_order: 5 })], {
      todo: ["a"],
      done: ["b"],
    });
    board.apply("a", [issue("a", { state_id: "done", sort_order: 9 })]);
    expect(board.grouped).toEqual({ todo: [], done: ["b", "a"] });
    expect(board.groupedIssueCount).toEqual({ all: 2, todo: 0, done: 2 });
    expect(board.highlight).toHaveBeenCalledWith("a");
  });

  it("moves the card even if another fetch already updated issuesMap", () => {
    const board = setup([issue("a", { state_id: "done" })], { todo: ["a"], done: [] });
    board.apply("a", [issue("a", { state_id: "done" })]);
    expect(board.grouped).toEqual({ todo: [], done: ["a"] });
  });

  it("re-sorts a column on a manual reorder", () => {
    const board = setup([issue("a", { sort_order: 1 }), issue("b", { sort_order: 2 })], { todo: ["a", "b"] });
    board.apply("a", [issue("a", { sort_order: 3 })]);
    expect(board.grouped.todo).toEqual(["b", "a"]);
  });

  it("changes nothing for an unchanged card", () => {
    const board = setup([issue("a")], { todo: ["a"] });
    board.apply("a", [issue("a")]);
    expect(board.groupedIssueCount).toEqual({ all: 1, todo: 1 });
    expect(board.highlight).not.toHaveBeenCalled();
  });

  it("removes a deleted or filtered out card but keeps the work item", () => {
    const board = setup([issue("a")], { todo: ["a"] });
    board.apply("a", []);
    expect(board.grouped.todo).toEqual([]);
    expect(board.groupedIssueCount).toEqual({ all: 0, todo: 0 });
    expect(board.issuesMap.a).toBeDefined();
  });

  it("does not count down for a card that was not on the board", () => {
    const board = setup([], { todo: [] });
    board.apply("a", []);
    expect(board.groupedIssueCount).toEqual({ all: 0, todo: 0 });
  });

  it("removes a card that left the cycle", () => {
    const board = setup([issue("a", { cycle_id: "c1" })], { todo: ["a"] });
    board.apply("a", [issue("a", { cycle_id: null })], { cycleId: "c1" });
    expect(board.grouped.todo).toEqual([]);
    expect(board.issuesMap.a.cycle_id).toBeNull();
  });

  it("adds a new card", () => {
    const board = setup([issue("b", { sort_order: 1 })], { todo: ["b"] }, { todo: 40 });
    board.apply("a", [issue("a", { sort_order: 99, created_at: new Date().toISOString() })]);
    expect(board.grouped.todo).toEqual(["b", "a"]);
    expect(board.groupedIssueCount.todo).toBe(41);
  });

  it("leaves an old work item of a page that is not loaded alone", () => {
    const board = setup([issue("b", { sort_order: 1 })], { todo: ["b"] }, { todo: 40 });
    board.apply("a", [issue("a", { sort_order: 99 })]);
    expect(board.grouped.todo).toEqual(["b"]);
    expect(board.groupedIssueCount.todo).toBe(40);
  });

  it("does not list sub work items when they are hidden", () => {
    const board = setup([], { todo: [] });
    applyBoardResults(
      { ...board.context, showSubIssues: false },
      [{ issueId: "a", actors: new Set(["other"]), deferred: false }],
      [issue("a", { parent_id: "p" })]
    );
    expect(board.grouped.todo).toEqual([]);
  });

  it("hands every applied work item to the reference check", () => {
    const board = setup([issue("a")], { todo: ["a"] });
    board.apply("a", [issue("a", { state_id: "qa" })]);
    expect(board.applied.map((entry) => entry.state_id)).toEqual(["qa"]);
  });
});

describe("applyBoardResults: group counts when pages are not loaded", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // 3 of 40 loaded in todo
  const partial = () =>
    setup(
      [issue("b", { sort_order: 1 }), issue("c", { state_id: "done", sort_order: 1 })],
      { todo: ["b"], done: ["c"] },
      {
        todo: 40,
        done: 10,
      }
    );

  it("asks the server to recount when a work item that is not loaded was removed", () => {
    const board = partial();
    expect(board.apply("zzz", [])).toBe(true);
    // nothing can be patched: the old group of that work item is unknown
    expect(board.groupedIssueCount).toMatchObject({ todo: 40, done: 10 });
  });

  it("asks for a recount when an old work item of another page moves into a loaded column", () => {
    const board = partial();
    expect(board.apply("far", [issue("far", { state_id: "done", sort_order: 0 })])).toBe(true);
  });

  it("asks for a recount when an old work item of an unloaded page lands on a page not loaded either", () => {
    const board = partial();
    expect(board.apply("far", [issue("far", { state_id: "done", sort_order: 99 })])).toBe(true);
    expect(board.grouped.done).toEqual(["c"]);
  });

  it("does not, when the whole board is loaded", () => {
    const board = setup([issue("b")], { todo: ["b"] });
    expect(board.apply("zzz", [])).toBe(false);
  });

  it("does not, for a card that is loaded: both counts are patched exactly", () => {
    const board = partial();
    expect(board.apply("b", [issue("b", { state_id: "done", sort_order: 5 })])).toBe(false);
    expect(board.groupedIssueCount).toMatchObject({ todo: 39, done: 11 });
    expect(board.apply("b", [])).toBe(false);
    expect(board.groupedIssueCount).toMatchObject({ done: 10 });
  });

  it("asks for a recount for a new work item too: it may be older than this board's load", () => {
    const board = partial();
    expect(board.apply("n", [issue("n", { created_at: new Date().toISOString() })])).toBe(true);
    // still patched at once, the recount only corrects
    expect(board.groupedIssueCount.todo).toBe(41);
  });

  it("does not, when a work item that is not loaded changed in a way that keeps its group", () => {
    const board = partial();
    // known before (peek, another list) and in the same column
    board.issuesMap.far = issue("far", { sort_order: 99 });
    expect(board.apply("far", [issue("far", { sort_order: 99, priority: "high" })])).toBe(false);
  });
});
