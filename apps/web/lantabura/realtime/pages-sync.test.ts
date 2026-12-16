/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TEntityEvent } from "./contract";
import { createPagesSyncCore } from "./pages-core";
import type { TPagesSyncDeps } from "./pages-core";
import {
  createNameEchoGuard,
  diffPage,
  isPageGone,
  pageNotices,
  pagesListPath,
  pickAppliedFields,
} from "./pages-decisions";
import type { TPageData, TPageFields } from "./pages-decisions";
import { parseRoute } from "./route";

const WS = "ws-1";
const SLUG = "ws";

const page = (id: string, extra: Partial<TPageData> = {}): TPageData => ({
  id,
  name: `Page ${id}`,
  access: 0,
  is_locked: false,
  archived_at: null,
  owned_by: "u1",
  project_ids: ["p1"],
  ...extra,
});

const event = (extra: Partial<TEntityEvent> = {}): TEntityEvent => ({
  v: 1,
  w: WS,
  p: "p1",
  e: "page",
  ids: ["a"],
  a: ["u2"],
  ...extra,
});

describe("decisions", () => {
  it("diffs the fields a reader sees, treating null and undefined alike", () => {
    const before: TPageFields = { ...page("a"), archived_at: undefined, color: undefined } as TPageFields;
    expect(diffPage(before, page("a"))).toEqual([]);
    expect(diffPage(before, page("a", { name: "New", is_locked: true }))).toEqual(["name", "is_locked"]);
    expect(diffPage(before, { archived_at: "2026-01-01" })).toEqual(["archived_at"]);
    // a field the server left out is not a change
    expect(diffPage(before, { name: "Page a" })).toEqual([]);
    expect(diffPage({ project_ids: ["p1", "p2"] }, { project_ids: ["p2", "p1"] })).toEqual([]);
    expect(diffPage({ project_ids: ["p1"] }, { project_ids: ["p2"] })).toEqual(["project_ids"]);
  });

  it("names lock and archive changes only", () => {
    const before = page("a");
    expect(pageNotices(before, page("a", { is_locked: true }))).toEqual(["locked"]);
    expect(pageNotices(page("a", { is_locked: true }), before)).toEqual(["unlocked"]);
    expect(pageNotices(before, page("a", { archived_at: "2026-01-01" }))).toEqual(["archived"]);
    expect(pageNotices(page("a", { archived_at: "2026-01-01" }), before)).toEqual(["restored"]);
    expect(pageNotices(before, page("a", { name: "Other", access: 1 }))).toEqual([]);
  });

  it("never takes the description from the server", () => {
    const picked = pickAppliedFields({
      ...page("a"),
      description_html: "<p>x</p>",
      description_json: {},
      is_favorite: true,
    });
    expect(picked).not.toHaveProperty("description_html");
    expect(picked).not.toHaveProperty("description_json");
    expect(picked).not.toHaveProperty("is_favorite");
    expect(picked).not.toHaveProperty("name");
    expect(picked).toMatchObject({ access: 0, is_locked: false, owned_by: "u1" });
  });

  it("recognises a lost page and builds the list path", () => {
    expect(isPageGone(404)).toBe(true);
    expect(isPageGone(403)).toBe(true);
    expect(isPageGone(500)).toBe(false);
    expect(isPageGone(undefined)).toBe(false);
    expect(pagesListPath("ws", "p1")).toBe("/ws/projects/p1/pages");
    expect(parseRoute(pagesListPath("ws", "p1"))).toEqual({ kind: "pages", projectId: "p1" });
  });
});

describe("name echo guard", () => {
  const setup = () => {
    const save = vi.fn(async () => ({}));
    const services = { update: save as (payload: { name?: string; color?: string }) => Promise<object> };
    const owner = {};
    const guard = createNameEchoGuard();
    return { save, services, owner, guard };
  };

  it("drops the one save of a name taken from the server", async () => {
    const { save, services, owner, guard } = setup();
    guard.expect(owner, services, "From server");
    await services.update({ name: "From server" });
    expect(save).not.toHaveBeenCalled();
    // the next one is the user's own
    await services.update({ name: "From server" });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("lets a different name and every other save through", async () => {
    const { save, services, owner, guard } = setup();
    guard.expect(owner, services, "From server");
    await services.update({ name: "Typed by the user" });
    await services.update({ name: "From server", color: "red" });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("wraps once and follows the newest name", async () => {
    const { save, services, owner, guard } = setup();
    guard.expect(owner, services, "One");
    guard.expect(owner, services, "Two");
    await services.update({ name: "One" });
    expect(save).toHaveBeenCalledTimes(1);
    guard.expect(owner, services, "Two");
    await services.update({ name: "Two" });
    expect(save).toHaveBeenCalledTimes(1);
  });
});

type TWorld = {
  path: string;
  workspace: { id: string; slug: string } | undefined;
  busy: boolean;
  /** the store */
  store: Map<string, TPageData>;
  /** the server's list */
  list: TPageData[];
  /** the server's answer for the open page */
  open: TPageData | "gone" | Error;
  /** runs while a request is in flight, like another action of this tab */
  meanwhile: (() => void) | undefined;
};

const setup = (initial: TPageData[], path = `/${SLUG}/projects/p1/pages`) => {
  const world: TWorld = {
    path,
    workspace: { id: WS, slug: SLUG },
    busy: false,
    store: new Map(initial.map((entry) => [entry.id, entry])),
    list: initial.map((entry) => ({ ...entry })),
    open: initial[0] ?? "gone",
    meanwhile: undefined,
  };
  const fetchList = vi.fn(async () => {
    world.meanwhile?.();
    return world.list;
  });
  const fetchPage = vi.fn(async () => {
    world.meanwhile?.();
    if (world.open instanceof Error) throw world.open;
    return world.open;
  });
  const applyPage = vi.fn((data: TPageData) => {
    world.store.set(data.id, { ...world.store.get(data.id), ...data });
  });
  const removePages = vi.fn((ids: string[]) => ids.forEach((id) => world.store.delete(id)));
  const highlight = vi.fn();
  const notify = vi.fn();
  const leave = vi.fn();
  const deps: TPagesSyncDeps = {
    debounceMs: 300,
    retryMs: 1000,
    getWorkspace: () => world.workspace,
    getRoute: () => parseRoute(world.path),
    isListBusy: () => world.busy,
    listPageIds: () => [...world.store.keys()],
    getPage: (id) => world.store.get(id) as TPageFields | undefined,
    fetchList,
    fetchPage,
    applyPage,
    removePages,
    highlight,
    notify,
    leave,
  };
  const sync = createPagesSyncCore(deps);
  return { world, sync, fetchList, fetchPage, applyPage, removePages, highlight, notify, leave };
};

const tick = (ms = 300) => vi.advanceTimersByTimeAsync(ms);

describe("pages sync: the list", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("claims page events, also those it ignores", () => {
    const { sync } = setup([page("a")], `/${SLUG}/projects/p1/issues`);
    expect(sync.onEntity(event())).toBe(true);
    expect(sync.onEntity(event({ e: "view" }))).toBe(false);
  });

  it("fetches the list once for a burst and reconciles it: add, update, drop", async () => {
    const { sync, world, fetchList, applyPage, removePages, highlight } = setup([page("a"), page("b"), page("c")]);
    world.list = [page("a", { name: "Renamed" }), page("b"), page("d")];
    sync.onEntity(event());
    sync.onEntity(event({ ids: ["b"] }));
    sync.onEntity(event({ ids: ["d"] }));
    await tick();

    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(applyPage).toHaveBeenCalledTimes(3);
    expect(removePages).toHaveBeenCalledWith(["c"]);
    expect(highlight).toHaveBeenCalledWith(["a", "d"]);
    expect(sortBy([...world.store.keys()])).toEqual(["a", "b", "d"]);
  });

  it("marks nothing for a change this tab made itself", async () => {
    const { sync, world, highlight } = setup([page("a", { name: "Mine" })]);
    world.list = [page("a", { name: "Mine" })];
    sync.onEntity(event({ a: ["u1"] }));
    await tick();
    expect(highlight).not.toHaveBeenCalled();
  });

  it("keeps what this tab added or removed while the request ran", async () => {
    const { sync, world, removePages, applyPage } = setup([page("a"), page("b")]);
    world.list = [page("a"), page("b")];
    world.meanwhile = () => {
      world.store.delete("b"); // this tab deleted b
      world.store.set("n", page("n")); // and created n
    };
    sync.onEntity(event());
    await tick();
    expect(applyPage.mock.calls.map((call) => call[0].id)).toEqual(["a"]);
    expect(removePages).not.toHaveBeenCalled();
    expect(sortBy([...world.store.keys()])).toEqual(["a", "n"]);
  });

  it("ignores events for other projects, other workspaces and routes without the list", async () => {
    const { sync, fetchList, fetchPage } = setup([page("a")]);
    sync.onEntity(event({ p: "p2" }));
    sync.onEntity(event({ w: "ws-2" }));
    await tick(2000);
    expect(fetchList).not.toHaveBeenCalled();

    const board = setup([page("a")], `/${SLUG}/projects/p1/issues`);
    board.sync.onEntity(event());
    await tick(2000);
    expect(board.fetchList).not.toHaveBeenCalled();
    expect(board.fetchPage).not.toHaveBeenCalled();
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("waits while the store loads the list itself, then asks again", async () => {
    const { sync, world, fetchList } = setup([page("a")]);
    world.busy = true;
    sync.onEntity(event());
    await tick();
    expect(fetchList).not.toHaveBeenCalled();
    world.busy = false;
    await tick(1000);
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it("retries a failed request", async () => {
    const { sync, fetchList } = setup([page("a")]);
    fetchList.mockRejectedValueOnce(new Error("network"));
    sync.onEntity(event());
    await tick();
    expect(fetchList).toHaveBeenCalledTimes(1);
    await tick(1000);
    expect(fetchList).toHaveBeenCalledTimes(2);
  });

  it("catch-up refreshes what is open", async () => {
    const { sync, fetchList } = setup([page("a")]);
    sync.catchUp();
    await tick();
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it("drops the answer when the reader moved to another workspace", async () => {
    const { sync, world, applyPage } = setup([page("a")]);
    world.meanwhile = () => {
      world.workspace = { id: "ws-2", slug: "other" };
    };
    sync.onEntity(event());
    await tick();
    expect(applyPage).not.toHaveBeenCalled();
  });

  it("stops after dispose", async () => {
    const { sync, fetchList } = setup([page("a")]);
    sync.onEntity(event());
    sync.dispose();
    await tick(2000);
    expect(fetchList).not.toHaveBeenCalled();
  });
});

describe("pages sync: the open page", () => {
  const open = () => setup([page("a")], `/${SLUG}/projects/p1/pages/a`);

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("updates the page and says when the editor turns read-only", async () => {
    const { sync, world, fetchPage, applyPage, notify, fetchList } = open();
    world.open = page("a", { name: "Renamed", is_locked: true });
    sync.onEntity(event({ ids: ["x", "a"] }));
    sync.onEntity(event({ ids: ["a"] }));
    await tick();

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(SLUG, "p1", "a");
    expect(fetchList).not.toHaveBeenCalled();
    expect(applyPage).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls).toEqual([["locked"]]);
  });

  it("says nothing for a change the store has already", async () => {
    const { sync, world, notify } = open();
    world.store.set("a", page("a", { is_locked: true, archived_at: "2026-01-01" }));
    world.open = page("a", { is_locked: true, archived_at: "2026-01-01" });
    sync.onEntity(event());
    await tick();
    expect(notify).not.toHaveBeenCalled();
  });

  it("ignores events for other pages", async () => {
    const { sync, fetchPage } = open();
    sync.onEntity(event({ ids: ["other"] }));
    await tick(2000);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("tells the reader and leaves for the list when the page is gone", async () => {
    const { sync, world, notify, leave, applyPage } = open();
    world.open = "gone";
    sync.onEntity(event());
    await tick();
    expect(notify).toHaveBeenCalledWith("gone");
    expect(leave).toHaveBeenCalledWith(SLUG, "p1");
    expect(applyPage).not.toHaveBeenCalled();
  });

  it("does not leave when the reader left the page meanwhile", async () => {
    const { sync, world, notify, leave } = open();
    world.open = "gone";
    world.meanwhile = () => {
      world.path = `/${SLUG}/projects/p1/pages`;
    };
    sync.onEntity(event());
    await tick();
    expect(notify).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });

  it("does nothing for a page this tab does not hold (still loading, or just deleted here)", async () => {
    const { sync, world, fetchPage } = open();
    world.store.clear();
    sync.onEntity(event());
    await tick();
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("does not leave on a failed request, it tries again", async () => {
    const { sync, world, fetchPage, leave, notify } = open();
    world.open = new Error("network");
    sync.onEntity(event());
    await tick();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    world.open = page("a", { archived_at: "2026-01-01" });
    await tick(1000);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(leave).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([["archived"]]);
  });

  it("catch-up refetches the open page", async () => {
    const { sync, fetchPage } = open();
    sync.catchUp();
    await tick();
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
