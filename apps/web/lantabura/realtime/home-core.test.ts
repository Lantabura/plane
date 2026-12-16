/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TEntityEvent, TIssueEvent } from "./contract";
import { createHomeSyncCore, listsWithIssues, listsWithProjects } from "./home-core";
import type { THomeList, THomeSyncDeps } from "./home-core";

const WS = "ws-1";

const list = (key: string, issues: string[], projects: string[] = [], isReady = true): THomeList => ({
  key,
  isReady,
  issueIds: new Set(issues),
  projectIds: new Set(projects),
});

const issueEvent = (ids: string[], topics: TIssueEvent["items"][number]["t"] = ["props"], w = WS): TIssueEvent => ({
  v: 1,
  w,
  p: "p1",
  items: ids.map((i) => ({ i, a: ["u2"], t: topics })),
});

const projectEvent = (ids: string[], w = WS): TEntityEvent => ({ v: 1, w, p: null, e: "project", ids, a: ["u2"] });

const setup = (lists: THomeList[], overrides: Partial<THomeSyncDeps> = {}) => {
  const world = { lists, workspace: { id: WS, slug: "ws" } as { id: string; slug: string } | undefined };
  const fetchList = vi.fn(async (_slug: string, key: string) => [{ key }]);
  const replaceList = vi.fn(() => true);
  const sync = createHomeSyncCore({
    debounceMs: 300,
    retryMs: 1000,
    getWorkspace: () => world.workspace,
    getLists: () => world.lists,
    fetchList,
    replaceList,
    ...overrides,
  });
  return { world, fetchList, replaceList, sync };
};

describe("list lookups", () => {
  const lists = [list("all item", ["i1"], ["p1"]), list("project", [], ["p2"])];

  it("finds lists by work item", () => {
    expect(listsWithIssues(lists, new Set(["i1", "x"])).map((entry) => entry.key)).toEqual(["all item"]);
    expect(listsWithIssues(lists, new Set(["x"]))).toEqual([]);
  });

  it("finds lists by project, any project when no id is given", () => {
    expect(listsWithProjects(lists, ["p2"]).map((entry) => entry.key)).toEqual(["project"]);
    expect(listsWithProjects(lists, []).map((entry) => entry.key)).toEqual(["all item", "project"]);
    expect(listsWithProjects([list("page", [], [])], [])).toEqual([]);
  });
});

describe("home sync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fetches the list again when a work item in it changes, once for a burst", async () => {
    const { sync, fetchList, replaceList } = setup([list("all item", ["i1", "i2"], ["p1"])]);
    sync.onIssue(issueEvent(["i1"]));
    sync.onIssue(issueEvent(["i2"]));
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(fetchList).toHaveBeenCalledWith("ws", "all item");
    expect(replaceList).toHaveBeenCalledWith("all item", [{ key: "all item" }]);
  });

  it("ignores work items that are not on Home, other topics and other workspaces", async () => {
    const { sync, fetchList } = setup([list("all item", ["i1"])]);
    sync.onIssue(issueEvent(["other"]));
    sync.onIssue(issueEvent(["i1"], ["comments", "activity"]));
    sync.onIssue(issueEvent(["i1"], ["props"], "ws-2"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchList).not.toHaveBeenCalled();
  });

  it("does nothing when Home is not open", async () => {
    const { sync, fetchList } = setup([]);
    sync.onIssue(issueEvent(["i1"]));
    sync.onEntity(projectEvent(["p1"]));
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchList).not.toHaveBeenCalled();
  });

  it("handles project events of this workspace, only for lists that show the project", async () => {
    const { sync, fetchList } = setup([list("all item", ["i1"], ["p1"]), list("project", [], ["p2"])]);
    expect(sync.onEntity(projectEvent(["p2"]))).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchList.mock.calls.map((call) => call[1])).toEqual(["project"]);
  });

  it("claims project events of another workspace without fetching, and leaves other kinds alone", async () => {
    const { sync, fetchList } = setup([list("all item", [], ["p1"])]);
    expect(sync.onEntity(projectEvent(["p1"], "ws-2"))).toBe(true);
    expect(sync.onEntity({ ...projectEvent(["p1"]), e: "page" })).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchList).not.toHaveBeenCalled();
  });

  it("catch-up fetches every list on screen", async () => {
    const { sync, fetchList } = setup([list("all item", []), list("issue", [])]);
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchList).toHaveBeenCalledTimes(2);
  });

  it("drops the answer for a list that is gone or another workspace", async () => {
    const { sync, world, replaceList } = setup([list("all item", ["i1"])], {
      fetchList: async () => {
        world.workspace = { id: "ws-2", slug: "other" };
        return [];
      },
    });
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300);
    expect(replaceList).not.toHaveBeenCalled();

    world.workspace = { id: WS, slug: "ws" };
    world.lists = [];
    sync.catchUp();
    await vi.advanceTimersByTimeAsync(300);
    expect(replaceList).not.toHaveBeenCalled();
  });

  it("retries a failed request, and a list that is still loading", async () => {
    let calls = 0;
    const { sync, replaceList, world } = setup([list("all item", ["i1"], [], false)], {
      fetchList: async () => {
        calls += 1;
        if (calls === 1) throw new Error("network");
        return [];
      },
    });
    sync.onIssue(issueEvent(["i1"]));
    await vi.advanceTimersByTimeAsync(300); // not ready: nothing fetched, retry in 1 s
    expect(calls).toBe(0);
    world.lists = [list("all item", ["i1"])];
    await vi.advanceTimersByTimeAsync(1000); // fails
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(2000); // succeeds
    expect(calls).toBe(2);
    expect(replaceList).toHaveBeenCalledTimes(1);
  });

  it("stops after dispose", async () => {
    const { sync, fetchList } = setup([list("all item", ["i1"])]);
    sync.onIssue(issueEvent(["i1"]));
    sync.dispose();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchList).not.toHaveBeenCalled();
  });
});
