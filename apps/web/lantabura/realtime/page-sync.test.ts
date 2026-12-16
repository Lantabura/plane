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
import type { TEntityEvent, TIssueEvent, TIssueTopic } from "./contract";
import { LocalWriteLog } from "./local-writes";
import { createPageSyncCore } from "./page-core";
import type { TPageEnv, TPageList } from "./page-core";
import {
  collectCatchUpIds,
  countIds,
  decideViewFilters,
  groupByProject,
  hasListTopic,
  MAX_CATCH_UP_IDS,
  toListParams,
} from "./page-decisions";
import { createKeyedRefetch } from "./page-refetch";

const OLD = "2020-01-01T00:00:00Z";
const issue = (id: string, projectId = "p1", extra: Partial<TIssue> = {}) =>
  ({
    id,
    project_id: projectId,
    name: `name ${id}`,
    sort_order: 1,
    parent_id: null,
    created_at: OLD,
    ...extra,
  }) as TIssue;

const PROFILE = "/acme/profile/u1/assigned/";
const PARAMS = { filters: "{}", sub_issue: true, assignees: "u1" };

const issueEvent = (
  ids: string[],
  { projectId = "p1", actors = ["b"], topics = ["props"] as TIssueTopic[], w = "w1" } = {}
): TIssueEvent => ({
  v: 1,
  w,
  p: projectId,
  items: ids.map((i) => ({ i, a: actors, t: topics })),
});

const entityEvent = (extra: Partial<TEntityEvent> = {}): TEntityEvent => ({
  v: 1,
  w: "w1",
  p: null,
  e: "view",
  ids: ["v1"],
  a: ["b"],
  ...extra,
});

/** A page on screen, and the server behind it: `serverIds` are the work items that still match the list. */
const setup = (options: { serverIds?: string[]; loaded?: { id: string; projectId: string }[] } = {}) => {
  const state = {
    path: PROFILE,
    key: "profile:u1:assigned",
    busy: false,
    params: PARAMS as Record<string, string | boolean> | undefined,
    dragging: new Set<string>(),
    anyDragging: false,
    titleBusy: false,
    openIds: new Set<string>(),
    names: {} as Record<string, string>,
    serverIds: new Set(options.serverIds ?? []),
    loaded: options.loaded ?? [],
    isLoaded: true,
    failViews: 0,
  };
  const writes = new LocalWriteLog();
  const drag = { end: () => {} };

  const list: TPageList = {
    get key() {
      return state.key;
    },
    isBusy: () => state.busy,
    getParams: () => state.params,
    getLoadedIssues: () => state.loaded,
    apply: vi.fn(() => false),
    refreshCounts: vi.fn(async () => "applied" as const),
    reload: vi.fn(async () => undefined),
  };
  const env = {
    getPathname: () => state.path,
    getWorkspace: () => ({ id: "w1", slug: "acme" }),
    // a new object per call, like the real one: its key is what the page is now
    getList: (route) =>
      route.kind === "profile" || route.kind === "workspace-view" ? { ...list, key: state.key } : undefined,
    getProjectIds: () => ["p1", "p2"],
    fetchIssues: vi.fn(async (_slug: string, projectId: string, ids: string[]) =>
      ids.filter((id) => state.serverIds.has(id)).map((id) => issue(id, projectId, { name: "server" }))
    ),
    changedSince: vi.fn(async (_slug: string, _projectId: string, _since: Date) => [] as string[]),
    getOpenIssueIds: () => state.openIds,
    getIssueName: (id) => state.names[id],
    watchDrag: (onEnd) => {
      drag.end = onEnd;
      return {
        isDragging: (id) => state.dragging.has(id),
        isAnyDragging: () => state.anyDragging,
        dispose: () => undefined,
      };
    },
    watchTitleInput: () => ({ isBusy: () => state.titleBusy, dispose: () => undefined }),
    views: {
      isWorkspaceListLoaded: () => state.isLoaded,
      refetchWorkspaceViews: vi.fn(async () => {
        if (state.failViews-- > 0) throw new Error("offline");
      }),
      isProjectListLoaded: () => state.isLoaded,
      loadedProjectIds: () => ["p1"],
      refetchProjectViews: vi.fn(async () => undefined),
    },
    onApplied: vi.fn((_issue: TIssue) => undefined),
    localWrites: writes,
  } satisfies TPageEnv;

  const sync = createPageSyncCore(env);
  return { state, list, env, sync, writes, endDrag: () => drag.end() };
};

/** The next request of the page answers when the test says so. */
const holdNextRequest = (env: TPageEnv) => {
  const pending = { release: (_issues: TIssue[]) => {} };
  vi.mocked(env.fetchIssues).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        pending.release = resolve;
      })
  );
  return pending;
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("which work items are asked for", () => {
  it("asks once per project for the changed ids, with the page's own filters", async () => {
    const { sync, env, list } = setup({ serverIds: ["i1", "i2", "j1"] });
    sync.onIssue(issueEvent(["i1", "i2"]));
    sync.onIssue(issueEvent(["j1"], { projectId: "p2" }));
    await vi.advanceTimersByTimeAsync(300);

    expect(env.fetchIssues).toHaveBeenCalledTimes(2);
    expect(env.fetchIssues).toHaveBeenCalledWith("acme", "p1", ["i1", "i2"], PARAMS);
    expect(env.fetchIssues).toHaveBeenCalledWith("acme", "p2", ["j1"], PARAMS);
    expect(list.apply).toHaveBeenCalledTimes(2);
  });

  it("splits a long list of ids into requests of 50", async () => {
    const ids = Array.from({ length: 120 }, (_, index) => `i${index}`);
    const { sync, env } = setup();
    sync.onIssue(issueEvent(ids));
    await vi.advanceTimersByTimeAsync(300);
    expect(vi.mocked(env.fetchIssues).mock.calls.map(([, , part]) => part.length)).toEqual([50, 50, 20]);
  });

  it("only cares about topics that change a row", async () => {
    const { sync, env } = setup();
    sync.onIssue(issueEvent(["i1"], { topics: ["description", "comments", "activity"] }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.fetchIssues).not.toHaveBeenCalled();

    sync.onIssue(issueEvent(["i2"], { topics: ["sub_issues"] }));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
  });

  it("ignores another workspace and pages that show no list", async () => {
    const { sync, env, state } = setup();
    sync.onIssue(issueEvent(["i1"], { w: "other" }));
    state.path = "/acme/projects/p1/issues/";
    sync.onIssue(issueEvent(["i2"]));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.fetchIssues).not.toHaveBeenCalled();
  });

  it("hands the actors on, so that the rows changed by others are highlighted", async () => {
    const { sync, list } = setup({ serverIds: ["i1"] });
    sync.onIssue(issueEvent(["i1"], { actors: ["b", "c"] }));
    await vi.advanceTimersByTimeAsync(300);
    const [changes] = vi.mocked(list.apply).mock.calls[0];
    expect(changes).toEqual([{ issueId: "i1", actors: new Set(["b", "c"]), deferred: false }]);
  });
});

describe("safety net", () => {
  it("hands every work item the list now holds to the check for unknown states and labels", async () => {
    const { sync, env } = setup({ serverIds: ["i1", "i2"] });
    sync.onIssue(issueEvent(["i1", "i2", "gone"]));
    await vi.advanceTimersByTimeAsync(300);
    expect(vi.mocked(env.onApplied).mock.calls.map(([applied]) => applied.id)).toEqual(["i1", "i2"]);
  });
});

describe("bursts", () => {
  it("makes one request for ten events in the same instant", async () => {
    const { sync, env } = setup();
    for (let index = 0; index < 10; index += 1) sync.onIssue(issueEvent([`i${index % 4}`, `k${index}`]));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
    expect(vi.mocked(env.fetchIssues).mock.calls[0][2]).toHaveLength(14);
  });

  it("makes at most two requests for ten events within one second", async () => {
    const { sync, env } = setup();
    for (let index = 0; index < 10; index += 1) {
      sync.onIssue(issueEvent([`i${index}`]));
      // oxlint-disable-next-line no-await-in-loop -- events arrive one after the other
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(5_000);
    expect(vi.mocked(env.fetchIssues).mock.calls.length).toBeLessThanOrEqual(2);
    const asked = vi.mocked(env.fetchIssues).mock.calls.flatMap(([, , ids]) => ids);
    expect(new Set(asked).size).toBe(10);
  });
});

describe("a list that is not ready or that moved on", () => {
  it("waits while the list is loading and asks again afterwards", async () => {
    const { sync, env, state } = setup();
    state.busy = true;
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.fetchIssues).not.toHaveBeenCalled();

    state.busy = false;
    await vi.advanceTimersByTimeAsync(1_500);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
  });

  it("gives up after three attempts: a list that loads brings the current state anyway", async () => {
    const { sync, env, state } = setup();
    state.busy = true;
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(20_000);
    state.busy = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(env.fetchIssues).not.toHaveBeenCalled();
  });

  it("drops an answer that arrives after the user moved to another tab", async () => {
    const { sync, env, state, list } = setup({ serverIds: ["i1"] });
    const pending = holdNextRequest(env);
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    state.key = "profile:u1:created";
    pending.release([issue("i1")]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(list.apply).not.toHaveBeenCalled();
  });

  it("drops an answer for old filters and asks again with the new ones", async () => {
    const { sync, env, state, list } = setup({ serverIds: ["i1"] });
    const pending = holdNextRequest(env);
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    state.params = { ...PARAMS, filters: '{"priority":"high"}' };
    pending.release([issue("i1")]);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(list.apply).toHaveBeenCalledTimes(1);
    expect(env.fetchIssues).toHaveBeenLastCalledWith("acme", "p1", ["i1"], state.params);
  });

  it("tries again after a failed request, three times at most", async () => {
    const { sync, env, list } = setup();
    vi.mocked(env.fetchIssues).mockRejectedValue(new Error("offline"));
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(env.fetchIssues).toHaveBeenCalledTimes(4);
    expect(list.apply).not.toHaveBeenCalled();
  });
});

describe("what the user is doing", () => {
  it("holds back this tab's own write for 4 s, then syncs it without a highlight", async () => {
    const { sync, env, writes, list } = setup({ serverIds: ["i1"] });
    writes.mark("i1", ["priority"]);
    sync.onIssue(issueEvent(["i1"], { actors: ["me"] }));
    await vi.advanceTimersByTimeAsync(3_900);
    expect(env.fetchIssues).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(200);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
    const [changes] = vi.mocked(list.apply).mock.calls[0];
    expect(changes[0]).toMatchObject({ issueId: "i1", deferred: true });
  });

  it("does not apply what the tab wrote while the request ran, and syncs it later", async () => {
    const { sync, env, writes, list } = setup({ serverIds: ["i1", "i2"] });
    vi.mocked(env.fetchIssues).mockImplementationOnce(async () => {
      writes.mark("i1", ["name"]);
      return [issue("i1"), issue("i2")];
    });
    sync.onIssue(issueEvent(["i1", "i2"]));
    await vi.advanceTimersByTimeAsync(300);
    const [first] = vi.mocked(list.apply).mock.calls[0];
    expect(first.map((change) => change.issueId)).toEqual(["i2"]);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.fetchIssues).toHaveBeenCalledTimes(2);
    expect(vi.mocked(env.fetchIssues).mock.calls[1][2]).toEqual(["i1"]);
  });

  it("waits for the end of a drag", async () => {
    const { sync, env, state, endDrag } = setup();
    state.dragging.add("i1");
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.fetchIssues).not.toHaveBeenCalled();

    state.dragging.clear();
    endDrag();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
  });

  it("keeps the title that is being typed in the open work item", async () => {
    const { sync, state, list } = setup({ serverIds: ["i1"] });
    state.titleBusy = true;
    state.openIds.add("i1");
    state.names.i1 = "my half-typed title";
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);

    const [, results] = vi.mocked(list.apply).mock.calls[0];
    expect(results[0].name).toBe("my half-typed title");
    // and the server's title comes once the user stopped typing
    state.titleBusy = false;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(vi.mocked(list.apply).mock.calls[1][1][0].name).toBe("server");
  });

  it("does not touch the title of a work item that is not open", async () => {
    const { sync, state, list } = setup({ serverIds: ["i1"] });
    state.titleBusy = true;
    state.names.i1 = "old";
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    expect(vi.mocked(list.apply).mock.calls[0][1][0].name).toBe("server");
  });
});

describe("with the real board patch", () => {
  const setupStore = () => {
    const issuesMap: Record<string, TIssue> = {
      a: issue("a", "p1", { sort_order: 1 }),
      b: issue("b", "p1", { sort_order: 2 }),
    };
    const grouped = { all: ["a", "b"] };
    const counts = { all: 2 };
    const store = {
      groupedIssueIds: grouped,
      orderBy: "sort_order",
      orderByKey: "sort_order",
      getArrayStringArray: (_issue: object, value: string | null) => [value ?? "None"].flat(),
      issuesSortWithOrderBy: (ids: string[]) => sortBy(ids, (id) => issuesMap[id].sort_order),
      accumulateIssueUpdates: (acc: Record<string, string>, _path: string[], action: string) => {
        acc.all = action;
      },
      updateIssueCount: (acc: Record<string, string>) => {
        for (const [key, action] of Object.entries(acc)) counts[key as "all"] += action === "ADD" ? 1 : -1;
      },
      getGroupIssueCount: () => counts.all,
    } as unknown as TBoardStore;
    const highlight = vi.fn();
    const apply: TPageList["apply"] = (changes, results) =>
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
          me: "me",
          highlight,
        },
        changes,
        results
      );
    return { grouped, counts, highlight, apply, issuesMap };
  };

  it("drops the row that no longer matches, adds the new match and highlights both", async () => {
    // b was unassigned from the user, c was assigned to them: the server only knows c
    const { sync, list } = setup({ serverIds: ["c"] });
    const board = setupStore();
    board.issuesMap.c = issue("c", "p1", { sort_order: 3, created_at: new Date().toISOString() });
    vi.mocked(list.apply).mockImplementation(board.apply);

    sync.onIssue(issueEvent(["b", "c"], { actors: ["other"] }));
    await vi.advanceTimersByTimeAsync(300);

    expect(board.grouped.all).toEqual(["a", "c"]);
    expect(board.counts.all).toBe(2);
    expect(board.highlight).toHaveBeenCalledWith("c");
    // the row that left cannot be highlighted: it is not on screen any more
    expect(board.highlight).not.toHaveBeenCalledWith("b");
  });

  it("highlights nothing for a catch-up and nothing for the tab's own change", async () => {
    const { sync, list, writes } = setup({ serverIds: ["a"], loaded: [{ id: "a", projectId: "p1" }] });
    const board = setupStore();
    vi.mocked(list.apply).mockImplementation(board.apply);

    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(list.apply).toHaveBeenCalledTimes(1);
    expect(board.highlight).not.toHaveBeenCalled();

    writes.mark("a", ["priority"]);
    sync.onIssue(issueEvent(["a"], { actors: ["me"] }));
    board.issuesMap.a = { ...board.issuesMap.a, priority: "high" };
    await vi.advanceTimersByTimeAsync(5_000);
    expect(board.highlight).not.toHaveBeenCalled();
  });
});

describe("catch-up after missed events", () => {
  it("asks for what the list holds plus what changed meanwhile, without clearing the list", async () => {
    const { sync, env, list } = setup({
      serverIds: ["a", "n1"],
      loaded: [
        { id: "a", projectId: "p1" },
        { id: "gone", projectId: "p1" },
      ],
    });
    vi.mocked(env.changedSince).mockImplementation(async (_slug, projectId) => (projectId === "p1" ? ["n1", "a"] : []));
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(env.changedSince).toHaveBeenCalledTimes(2);
    expect(env.fetchIssues).toHaveBeenCalledTimes(1);
    expect(env.fetchIssues).toHaveBeenCalledWith("acme", "p1", ["a", "gone", "n1"], PARAMS);
    expect(list.reload).not.toHaveBeenCalled();
    const [changes] = vi.mocked(list.apply).mock.calls[0];
    expect(changes.map((change) => change.actors.size)).toEqual([0, 0, 0]);
  });

  it("reloads the list when too much changed to ask for it", async () => {
    const { sync, env, list } = setup();
    vi.mocked(env.changedSince).mockResolvedValue(Array.from({ length: MAX_CATCH_UP_IDS + 1 }, (_, i) => `i${i}`));
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(list.reload).toHaveBeenCalledTimes(1);
    expect(env.fetchIssues).not.toHaveBeenCalled();
  });

  it("waits while the list is loading or a card is dragged", async () => {
    const { sync, env, state } = setup({ loaded: [{ id: "a", projectId: "p1" }] });
    state.busy = true;
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(env.changedSince).not.toHaveBeenCalled();

    state.busy = false;
    state.anyDragging = true;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.changedSince).not.toHaveBeenCalled();

    state.anyDragging = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.changedSince).toHaveBeenCalledTimes(2);
  });

  it("starts from the last event it saw, minus a margin", async () => {
    const { sync, env } = setup({ loaded: [{ id: "a", projectId: "p1" }] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    sync.onIssue(issueEvent(["z"], { topics: ["comments"] }));
    vi.setSystemTime(new Date("2026-01-01T10:30:00Z"));
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    const since = vi.mocked(env.changedSince).mock.calls[0][2];
    expect(since.toISOString()).toBe("2026-01-01T09:59:00.000Z");
  });

  it("refreshes the loaded view lists as well", async () => {
    const { sync, env } = setup();
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(env.views.refetchWorkspaceViews).toHaveBeenCalledTimes(1);
    expect(env.views.refetchProjectViews).toHaveBeenCalledWith("acme", "p1", undefined, []);
  });

  it("refreshes the open project view even when its project's list was never loaded", async () => {
    const { sync, env, state } = setup();
    state.path = "/acme/projects/p2/views/v2/";
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(env.views.refetchProjectViews).toHaveBeenCalledWith("acme", "p2", "v2", []);
  });
});

describe("view events", () => {
  it("refetches the workspace views once for a burst, and passes the open view along", async () => {
    const { sync, env, state } = setup();
    state.path = "/acme/workspace-views/v1/";
    for (let index = 0; index < 10; index += 1) expect(sync.onEntity(entityEvent())).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.views.refetchWorkspaceViews).toHaveBeenCalledTimes(1);
    expect(env.views.refetchWorkspaceViews).toHaveBeenCalledWith("acme", "w1", "v1", ["b"]);
  });

  it("refetches the project's view list for a project view, and only if it was loaded", async () => {
    const { sync, env, state } = setup();
    expect(sync.onEntity(entityEvent({ p: "p1" }))).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(env.views.refetchProjectViews).toHaveBeenCalledWith("acme", "p1", undefined, ["b"]);
    expect(env.views.refetchWorkspaceViews).not.toHaveBeenCalled();

    state.isLoaded = false;
    expect(sync.onEntity(entityEvent({ p: "p1" }))).toBe(false);
    expect(sync.onEntity(entityEvent())).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.views.refetchProjectViews).toHaveBeenCalledTimes(1);
  });

  it("passes the open project view and everyone who changed views in the burst", async () => {
    const { sync, env, state } = setup();
    state.path = "/acme/projects/p1/views/v1/";
    sync.onEntity(entityEvent({ p: "p1", a: ["b"] }));
    sync.onEntity(entityEvent({ p: "p1", a: ["c", "b"] }));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.views.refetchProjectViews).toHaveBeenCalledWith("acme", "p1", "v1", ["b", "c"]);
  });

  it("leaves other kinds and other workspaces to the others", async () => {
    const { sync, env } = setup();
    expect(sync.onEntity(entityEvent({ e: "state", p: "p1" }))).toBe(false);
    expect(sync.onEntity(entityEvent({ w: "other" }))).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.views.refetchWorkspaceViews).not.toHaveBeenCalled();
  });

  it("tries again when the refetch fails", async () => {
    const { sync, env, state } = setup();
    state.failViews = 1;
    sync.onEntity(entityEvent());
    await vi.advanceTimersByTimeAsync(300);
    expect(env.views.refetchWorkspaceViews).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(env.views.refetchWorkspaceViews).toHaveBeenCalledTimes(2);
  });
});

describe("dispose", () => {
  it("stops everything", async () => {
    const { sync, env } = setup();
    sync.onIssue(issueEvent(["i1"]));
    sync.onEntity(entityEvent());
    sync.catchUp();
    sync.dispose();
    sync.onIssue(issueEvent(["i2"]));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(env.fetchIssues).not.toHaveBeenCalled();
    expect(env.views.refetchWorkspaceViews).not.toHaveBeenCalled();
    expect(env.changedSince).not.toHaveBeenCalled();
  });
});

describe("page-decisions", () => {
  it("knows the topics that change a row", () => {
    expect(hasListTopic(["props"])).toBe(true);
    expect(hasListTopic(new Set<TIssueTopic>(["comments", "sub_issues"]))).toBe(true);
    expect(hasListTopic(["comments", "activity", "description"])).toBe(false);
  });

  it("keeps the filters of the query, nothing of pagination, grouping or ordering", () => {
    expect(
      toListParams({
        filters: '{"a":1}',
        sub_issue: false,
        assignees: "u1",
        cursor: "100:0:0",
        per_page: "100",
        group_by: "state_id",
        order_by: "-created_at",
        layout: "list",
        created_by: undefined,
        subscriber: "",
      })
    ).toEqual({ filters: '{"a":1}', sub_issue: false, assignees: "u1" });
    expect(toListParams(undefined)).toEqual({});
  });

  it("groups by project", () => {
    const groups = groupByProject([
      { projectId: "p1", n: 1 },
      { projectId: "p2", n: 2 },
      { projectId: "p1", n: 3 },
    ]);
    expect(groups.get("p1")?.map((item) => item.n)).toEqual([1, 3]);
    expect([...groups.keys()]).toEqual(["p1", "p2"]);
  });

  it("merges the loaded ids with the changed ones without repeating any", () => {
    const ids = collectCatchUpIds(
      [
        { id: "a", projectId: "p1" },
        { id: "b", projectId: "p2" },
      ],
      new Map([
        ["p1", ["a", "c"]],
        ["p3", ["d"]],
      ])
    );
    expect(Object.fromEntries(ids)).toEqual({ p1: ["a", "c"], p2: ["b"], p3: ["d"] });
    expect(countIds(ids)).toBe(4);
  });

  describe("decideViewFilters", () => {
    const saved = { and: [{ priority: "high" }] };
    const next = { and: [{ priority: "low" }] };

    it("shows the new filters when the page still has the saved ones", () => {
      expect(decideViewFilters({ saved, next, current: { ...saved } })).toBe("apply");
      expect(decideViewFilters({ saved: undefined, next, current: {} })).toBe("apply");
    });

    it("keeps the unsaved changes the user is working with, and tells them", () => {
      expect(decideViewFilters({ saved, next, current: { and: [{ state: "x" }] } })).toBe("notify");
    });

    it("does nothing when the filters did not change, or the page shows them already", () => {
      expect(decideViewFilters({ saved, next: { ...saved }, current: saved })).toBe("keep");
      expect(decideViewFilters({ saved, next, current: { ...next } })).toBe("keep");
      expect(decideViewFilters({ saved: null, next: undefined, current: {} })).toBe("keep");
    });
  });
});

describe("createKeyedRefetch", () => {
  it("runs one request in flight and one trailing request behind it, per key", async () => {
    const release = new Map<string, () => void>();
    const run = vi.fn(
      (key: string) =>
        new Promise<void>((resolve) => {
          release.set(key, resolve);
        })
    );
    const refetch = createKeyedRefetch(run);
    refetch.request("a");
    refetch.request("b");
    await vi.advanceTimersByTimeAsync(300);
    expect(run.mock.calls.map(([key]) => key)).toEqual(["a", "b"]);

    refetch.request("a");
    refetch.request("a");
    refetch.request("a");
    release.get("a")?.();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(run.mock.calls.map(([key]) => key)).toEqual(["a", "b", "a"]);
    refetch.dispose();
  });
});
