/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RootStore } from "@/store/root.store";
import type { TEntityEvent } from "./contract";
import {
  findLostProjects,
  isInsideProject,
  projectsListPath,
  shouldRedirect,
  snapshotJoined,
} from "./project-decisions";
import type { TProjectLike } from "./project-decisions";
import type { TProjectSyncDeps } from "./project-deps";
import { createRefetchQueue } from "./project-fetch-queue";
import { createProjectSync } from "./project-sync";

const WS = "ws-1";
const SLUG = "lantabura-local";

const project = (id: string, extra: Partial<TProjectLike> = {}): TProjectLike => ({
  id,
  name: `Project ${id}`,
  identifier: id.toUpperCase(),
  member_role: 15,
  workspace: WS,
  ...extra,
});

const event = (extra: Partial<TEntityEvent> = {}): TEntityEvent => ({
  v: 1,
  w: WS,
  p: null,
  e: "project",
  ids: ["p1"],
  a: [],
  ...extra,
});

const deferred = () => {
  const handle = { resolve: () => undefined as void };
  const promise = new Promise<void>((done) => {
    handle.resolve = done;
  });
  return { promise, resolve: () => handle.resolve() };
};

/** A store that merges like the real one, and a server the test changes. */
const setup = (initial: TProjectLike[], overrides: Partial<TProjectSyncDeps> = {}) => {
  const store = new Map<string, TProjectLike>(initial.map((entry) => [entry.id, entry]));
  const world = {
    server: initial.map((entry) => ({ ...entry })) as TProjectLike[],
    pathname: `/${SLUG}/projects/`,
    workspace: { slug: SLUG, id: WS } as { slug: string; id: string } | undefined,
    loaded: "partial" as "partial" | "complete" | undefined,
    peek: undefined as string | undefined,
    /** runs while the request is in flight, like another action of this tab */
    meanwhile: undefined as (() => void) | undefined,
  };
  const fetchList = vi.fn(async () => {
    world.meanwhile?.();
    for (const entry of world.server) store.set(entry.id, { ...store.get(entry.id), ...entry });
    return world.server;
  });
  const notifyLost = vi.fn();
  const navigate = vi.fn();
  const closePeek = vi.fn(() => {
    world.peek = undefined;
  });
  const deps: TProjectSyncDeps = {
    getWorkspace: () => world.workspace,
    loadedList: () => world.loaded,
    joinedProjects: (workspaceId) => snapshotJoined(store.values(), workspaceId),
    projectIds: () => [...store.keys()],
    hasProject: (id) => store.has(id),
    fetchList,
    removeProjects: (_slug, ids) => {
      for (const id of ids) store.delete(id);
    },
    getPathname: () => world.pathname,
    getPeekProjectId: () => world.peek,
    closePeek,
    notifyLost,
    navigate,
    ...overrides,
  };
  const sync = createProjectSync({} as RootStore, deps);
  const settle = () => vi.advanceTimersByTimeAsync(300);
  return { store, world, sync, fetchList, notifyLost, navigate, closePeek, settle };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("findLostProjects", () => {
  const before = snapshotJoined([project("p1"), project("p2")], WS);

  it("finds a project that is listed without this user as a member", () => {
    const server = new Map([
      ["p1", project("p1", { member_role: null })],
      ["p2", project("p2")],
    ]);
    expect(findLostProjects(before, server, () => true)).toEqual([
      { id: "p1", name: "Project p1", identifier: "P1", reason: "removed" },
    ]);
  });

  it("finds a project that is not listed any more", () => {
    const server = new Map([["p2", project("p2")]]);
    expect(findLostProjects(before, server, () => true)).toEqual([
      { id: "p1", name: "Project p1", identifier: "P1", reason: "gone" },
    ]);
  });

  it("ignores a project this tab already removed itself", () => {
    const server = new Map([["p2", project("p2")]]);
    expect(findLostProjects(before, server, (id) => id !== "p1")).toEqual([]);
  });

  it("does not report projects that were never joined or are still joined", () => {
    const server = new Map([
      ["p1", project("p1")],
      ["p2", project("p2")],
      ["p3", project("p3", { member_role: null })],
    ]);
    expect(findLostProjects(before, server, () => true)).toEqual([]);
  });

  it("snapshots only joined projects of the workspace", () => {
    const joined = snapshotJoined(
      [project("a"), project("b", { member_role: null }), project("c", { workspace: "other" })],
      WS
    );
    expect([...joined.keys()]).toEqual(["a"]);
  });
});

describe("isInsideProject and shouldRedirect", () => {
  const p1 = { id: "p1", identifier: "ABC" };
  const lost = [{ ...p1, name: "One", reason: "removed" as const }];

  it("is inside for every page of the project and its settings", () => {
    for (const path of [
      "/ws/projects/p1/issues/",
      "/ws/projects/p1/issues/i9/",
      "/ws/projects/p1/cycles/c1/",
      "/ws/projects/p1/modules/",
      "/ws/projects/p1/views/v1/",
      "/ws/projects/p1/pages/pg1/",
      "/ws/projects/p1/settings/",
      "/ws/settings/projects/p1/members/",
      "/ws/projects/p1",
    ]) {
      expect(isInsideProject(path, p1), path).toBe(true);
    }
  });

  it("is inside for a work item opened by its identifier", () => {
    expect(isInsideProject("/ws/browse/ABC-12/", p1)).toBe(true);
    expect(isInsideProject("/ws/browse/abc-12", p1)).toBe(true);
  });

  it("is not inside for other pages", () => {
    for (const path of [
      "/ws/projects/",
      "/ws/projects/p10/issues/",
      "/ws/browse/ABCD-12/",
      "/ws/browse/XYZ-1/",
      "/ws/notifications/",
    ]) {
      expect(isInsideProject(path, p1), path).toBe(false);
    }
  });

  it("redirects only when the open page is a lost project", () => {
    expect(shouldRedirect("/ws/projects/p1/issues/", lost)).toBe(true);
    expect(shouldRedirect("/ws/projects/p2/issues/", lost)).toBe(false);
  });

  it("goes to the Projects list of the workspace", () => {
    expect(projectsListPath("ws")).toBe("/ws/projects/");
  });
});

describe("createRefetchQueue", () => {
  it("runs once for a burst, and once more for what came in while it ran", async () => {
    const gate = deferred();
    const run = vi.fn(() => gate.promise);
    const queue = createRefetchQueue({ run });
    for (let i = 0; i < 10; i += 1) queue.request();
    await vi.advanceTimersByTimeAsync(300);
    expect(run).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 10; i += 1) queue.request();
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(2);
    queue.dispose();
  });

  it("retries with a longer wait and gives up after three failures", async () => {
    const run = vi.fn(async () => {
      throw new Error("down");
    });
    const queue = createRefetchQueue({ run });
    queue.request();
    await vi.advanceTimersByTimeAsync(300);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(run).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(3);
    queue.dispose();
  });

  it("does nothing after dispose", async () => {
    const run = vi.fn(async () => undefined);
    const queue = createRefetchQueue({ run });
    queue.request();
    queue.dispose();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("createProjectSync", () => {
  it("handles project events and leaves the other entities alone", () => {
    const { sync } = setup([project("p1")]);
    expect(sync.onEntity(event())).toBe(true);
    expect(sync.onEntity(event({ e: "member", p: "p1" }))).toBe(false);
    sync.dispose();
  });

  it("shows a project this user was added to, without a notice", async () => {
    const { sync, world, store, settle, notifyLost, navigate } = setup([project("p1")]);
    world.server = [project("p1"), project("p2")];
    sync.onEntity(event({ ids: ["p2"] }));
    await settle();
    expect(store.get("p2")?.member_role).toBe(15);
    expect(notifyLost).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("updates a renamed project", async () => {
    const { sync, world, store, settle } = setup([project("p1")]);
    world.server = [project("p1", { name: "Renamed" })];
    sync.onEntity(event());
    await settle();
    expect(store.get("p1")?.name).toBe("Renamed");
    sync.dispose();
  });

  it("drops a project that is gone from the response", async () => {
    const { sync, world, store, settle } = setup([project("p1"), project("p2", { member_role: null })]);
    world.server = [project("p1")];
    sync.onEntity(event());
    await settle();
    expect([...store.keys()]).toEqual(["p1"]);
    sync.dispose();
  });

  it("tells a user who was removed while inside the project, and moves them to the Projects list", async () => {
    const { sync, world, settle, notifyLost, navigate } = setup([project("p1"), project("p2")]);
    world.pathname = `/${SLUG}/projects/p1/issues/i1/`;
    world.server = [project("p1", { member_role: null }), project("p2")];
    sync.onEntity(event());
    await settle();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`/${SLUG}/projects/`);
    expect(notifyLost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "p1", reason: "removed" }));
    sync.dispose();
  });

  it("tells a user who was removed elsewhere, without a redirect", async () => {
    const { sync, world, settle, notifyLost, navigate } = setup([project("p1"), project("p2")]);
    world.pathname = `/${SLUG}/projects/p2/issues/`;
    world.server = [project("p1", { member_role: null }), project("p2")];
    sync.onEntity(event());
    await settle();
    expect(notifyLost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "p1" }));
    expect(navigate).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("treats a project that disappeared from the response as lost access", async () => {
    const { sync, world, store, settle, notifyLost, navigate } = setup([project("p1")]);
    world.pathname = `/${SLUG}/projects/p1/settings/`;
    world.server = [];
    sync.onEntity(event());
    await settle();
    expect(store.has("p1")).toBe(false);
    expect(navigate).toHaveBeenCalledWith(`/${SLUG}/projects/`);
    expect(notifyLost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "p1", reason: "gone" }));
    sync.dispose();
  });

  it("gives no notice for a project this tab left itself", async () => {
    const { sync, world, store, settle, notifyLost, navigate } = setup([project("p1")]);
    world.server = [];
    // the leave flow removes the project from the store while the refetch runs
    world.meanwhile = () => store.delete("p1");
    sync.onEntity(event());
    await settle();
    expect(notifyLost).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("closes an open peek of the lost project", async () => {
    const { sync, world, settle, closePeek } = setup([project("p1"), project("p2")]);
    world.peek = "p1";
    world.server = [project("p1", { member_role: null }), project("p2")];
    sync.onEntity(event());
    await settle();
    expect(closePeek).toHaveBeenCalledTimes(1);
    sync.dispose();
  });

  it("keeps a peek of another project", async () => {
    const { sync, world, settle, closePeek } = setup([project("p1"), project("p2")]);
    world.peek = "p2";
    world.server = [project("p1", { member_role: null }), project("p2")];
    sync.onEntity(event());
    await settle();
    expect(closePeek).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("sends one or two requests for a burst of ten events", async () => {
    const gate = deferred();
    const { sync, fetchList } = setup([project("p1")]);
    fetchList.mockImplementationOnce(async () => {
      await gate.promise;
      return [project("p1")];
    });
    for (let i = 0; i < 10; i += 1) sync.onEntity(event());
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchList).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i += 1) sync.onEntity(event());
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(600);
    expect(fetchList).toHaveBeenCalledTimes(2);
    sync.dispose();
  });

  it("ignores events of another workspace", async () => {
    const { sync, fetchList, settle } = setup([project("p1")]);
    expect(sync.onEntity(event({ w: "other" }))).toBe(true);
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("does nothing while this tab has not loaded the project list", async () => {
    const { sync, world, fetchList, settle } = setup([project("p1")]);
    world.loaded = undefined;
    sync.onEntity(event());
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("retries a failed request without a notice", async () => {
    const { sync, world, store, fetchList, settle, notifyLost, navigate } = setup([project("p1")]);
    fetchList.mockRejectedValueOnce(new Error("offline"));
    world.server = [project("p1", { name: "After retry" })];
    sync.onEntity(event());
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchList).toHaveBeenCalledTimes(2);
    expect(store.get("p1")?.name).toBe("After retry");
    expect(notifyLost).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("drops the result when the user changed workspace meanwhile", async () => {
    const { sync, world, settle, notifyLost, navigate, fetchList } = setup([project("p1")]);
    world.server = [];
    fetchList.mockImplementationOnce(async () => {
      world.workspace = { slug: "other", id: "ws-2" };
      return [];
    });
    sync.onEntity(event());
    await settle();
    expect(notifyLost).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    sync.dispose();
  });

  it("fetches once after missed events", async () => {
    const { sync, fetchList, settle } = setup([project("p1")]);
    sync.catchUp();
    sync.catchUp();
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(1);
    sync.dispose();
  });
});

describe("project detail", () => {
  it("fetches the detail of the open project when an event names it, and only then", async () => {
    const fetchDetails = vi.fn(async () => undefined);
    const { sync, world, settle } = setup([project("p1"), project("p2")], { fetchDetails });
    world.pathname = `/${SLUG}/projects/p1/issues/`;
    sync.onEntity(event({ ids: ["p2"] }));
    await settle();
    expect(fetchDetails).not.toHaveBeenCalled();

    sync.onEntity(event({ ids: ["p1"] }));
    await settle();
    expect(fetchDetails).toHaveBeenCalledWith(SLUG, "p1");
  });

  it("fetches it after missed events, and not for a page outside any project", async () => {
    const fetchDetails = vi.fn(async () => undefined);
    const { sync, world, settle } = setup([project("p1")], { fetchDetails });
    sync.catchUp();
    await settle();
    expect(fetchDetails).not.toHaveBeenCalled();

    world.pathname = `/${SLUG}/settings/projects/p1/`;
    sync.catchUp();
    await settle();
    expect(fetchDetails).toHaveBeenCalledTimes(1);
  });

  it("asks again for the same project after a failure", async () => {
    const fetchDetails = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const { sync, world } = setup([project("p1")], { fetchDetails, retryMs: 1_000 });
    world.pathname = `/${SLUG}/projects/p1/pages/`;
    sync.onEntity(event({ ids: ["p1"] }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchDetails).toHaveBeenCalledTimes(2);
  });
});
