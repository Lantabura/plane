/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TActorId, TIssueEvent, TIssueTopic } from "./contract";
import {
  fingerprintRow,
  listPageSize,
  openIdFromSearch,
  pickActor,
  pickSectionTopics,
  planList,
  shouldHighlightRow,
} from "./intake-decisions";
import type { TIntakeServerList, TIntakeSyncDeps, TOpenItem } from "./intake-deps";
import { createIntakeSyncCore } from "./intake-sync";

const WS = "ws-1";
const SLUG = "lantabura-local";
const PROJECT = "p1";
const ME = "me";

describe("intake decisions", () => {
  it("asks for every loaded row in one request, within the server's limit", () => {
    expect(listPageSize(0)).toBe(10);
    expect(listPageSize(10)).toBe(10);
    expect(listPageSize(30)).toBe(30);
    expect(listPageSize(5_000)).toBe(1_000);
  });

  it("fingerprints what a row shows, whatever the order of the labels", () => {
    const base = { status: -2, issue: { name: "a", priority: "low", label_ids: ["l1", "l2"] } };
    expect(fingerprintRow(base)).toBe(fingerprintRow({ ...base, issue: { ...base.issue, label_ids: ["l2", "l1"] } }));
    expect(fingerprintRow(base)).not.toBe(fingerprintRow({ ...base, status: 1 }));
    expect(fingerprintRow(base)).not.toBe(fingerprintRow({ ...base, issue: { ...base.issue, name: "b" } }));
    expect(fingerprintRow(base)).not.toBe(fingerprintRow({ ...base, snoozed_till: "2026-12-20" }));
  });

  it("plans the list: server order, new and changed rows, dropped rows, the open item stays", () => {
    const plan = planList({
      current: ["a", "b", "c"],
      known: new Map([
        ["a", "1"],
        ["b", "1"],
        ["c", "1"],
      ]),
      server: [
        { id: "n", fingerprint: "1" },
        { id: "a", fingerprint: "2" },
        { id: "b", fingerprint: "1" },
      ],
      keep: new Set(["c"]),
    });
    expect(plan.ids).toEqual(["n", "a", "b", "c"]);
    expect(plan.dropped).toEqual([]);
    expect(plan.changed).toEqual(["n", "a"]);

    const dropped = planList({
      current: ["a", "b"],
      known: new Map(),
      server: [{ id: "a", fingerprint: "1" }],
      keep: new Set(["x"]),
    });
    // an open item this tab does not hold is not added
    expect(dropped.ids).toEqual(["a"]);
    expect(dropped.dropped).toEqual(["b"]);
  });

  it("highlights changes of others only, and nothing without actors", () => {
    expect(shouldHighlightRow(new Set(["u2"]), ME)).toBe(true);
    expect(shouldHighlightRow(new Set([null]), ME)).toBe(true);
    expect(shouldHighlightRow(new Set([ME]), ME)).toBe(false);
    expect(shouldHighlightRow(new Set(), ME)).toBe(false);
    expect(shouldHighlightRow(undefined, ME)).toBe(false);
  });

  it("reads the open item from the query string and picks section topics", () => {
    expect(openIdFromSearch("?currentTab=open&inboxIssueId=i1")).toBe("i1");
    expect(openIdFromSearch("?currentTab=open")).toBeUndefined();
    expect(sortBy([...pickSectionTopics(["props", "activity", "links", "comments"])])).toEqual([
      "activity",
      "comments",
    ]);
    expect(pickActor(new Set([ME, "u2"]), ME)).toBe("u2");
    expect(pickActor(new Set([ME]), ME)).toBe(ME);
    expect(pickActor(new Set(), ME)).toBeNull();
  });
});

type TRow = { id: string; name: string; status: number };

const rowFingerprint = (row: TRow) => fingerprintRow({ status: row.status, issue: { name: row.name } });

/** The store of this tab and the server behind it, both changed by the tests. */
const setup = (overrides: Partial<TIntakeSyncDeps> = {}) => {
  const world = {
    pathname: `/${SLUG}/projects/${PROJECT}/intake`,
    search: "",
    workspace: { id: WS, slug: SLUG } as { id: string; slug: string } | undefined,
    key: "open",
    busy: false,
    ids: ["a", "b"],
    store: new Map<string, TRow>([
      ["a", { id: "a", name: "A", status: -2 }],
      ["b", { id: "b", name: "B", status: -2 }],
    ]),
    server: [
      { id: "a", name: "A", status: -2 },
      { id: "b", name: "B", status: -2 },
    ] as TRow[],
    openServer: undefined as TOpenItem | undefined,
    titleBusy: false,
    editor: { storeHtml: "<p>old</p>", editorHtml: "<p>old</p>" as string | undefined, isBusy: false },
    sectionsOk: true,
  };

  const fetchList = vi.fn(async (_slug: string, _projectId: string, _perPage: number): Promise<TIntakeServerList> => {
    const rows = world.server.map((row) => ({ ...row }));
    return { rows: rows.map((row) => ({ id: row.id, fingerprint: rowFingerprint(row) })), raw: rows };
  });
  const applyList = vi.fn<TIntakeSyncDeps["applyList"]>((_slug, _projectId, list, plan) => {
    for (const row of list.raw as TRow[]) world.store.set(row.id, row);
    world.ids = plan.ids;
    for (const id of plan.dropped) world.store.delete(id);
  });
  const fetchOpen = vi.fn(async (): Promise<TOpenItem | undefined> => world.openServer);
  const applyOpen = vi.fn<TIntakeSyncDeps["applyOpen"]>();
  const dropItem = vi.fn<TIntakeSyncDeps["dropItem"]>((_projectId, issueId) => {
    world.ids = world.ids.filter((id) => id !== issueId);
    world.store.delete(issueId);
  });
  const applyDescription = vi.fn<TIntakeSyncDeps["applyDescription"]>();
  const notifyDescription = vi.fn<TIntakeSyncDeps["notifyDescription"]>();
  const clearDescriptionNotice = vi.fn<TIntakeSyncDeps["clearDescriptionNotice"]>();
  const syncSections = vi.fn<TIntakeSyncDeps["syncSections"]>(async () => world.sectionsOk);
  const highlight = vi.fn<TIntakeSyncDeps["highlight"]>();

  const deps: TIntakeSyncDeps = {
    debounceMs: 50,
    retryMs: 100,
    getPathname: () => world.pathname,
    getSearch: () => world.search,
    getWorkspace: () => world.workspace,
    getMe: () => ME,
    getList: (projectId) =>
      projectId === PROJECT
        ? {
            key: world.key,
            isBusy: world.busy,
            ids: [...world.ids],
            fingerprints: new Map(
              world.ids.flatMap((id) => (world.store.has(id) ? [[id, rowFingerprint(world.store.get(id)!)]] : []))
            ),
          }
        : undefined,
    isTitleBusy: () => world.titleBusy,
    fetchList,
    applyList,
    fetchOpen,
    applyOpen,
    dropItem,
    getDescriptionState: () => ({ ...world.editor }),
    applyDescription,
    notifyDescription,
    clearDescriptionNotice,
    syncSections,
    highlight,
    ...overrides,
  };
  const sync = createIntakeSyncCore(deps);
  return {
    world,
    sync,
    fetchList,
    applyList,
    fetchOpen,
    applyOpen,
    dropItem,
    applyDescription,
    notifyDescription,
    clearDescriptionNotice,
    syncSections,
    highlight,
  };
};

const event = (
  items: { i: string; a?: TActorId[]; t?: TIssueTopic[] }[],
  extra: Partial<TIssueEvent> = {}
): TIssueEvent => ({
  v: 1,
  w: WS,
  p: PROJECT,
  items: items.map((item) => ({ i: item.i, a: item.a ?? ["u2"], t: item.t ?? ["props", "activity"] })),
  ...extra,
});

const settle = () => vi.advanceTimersByTimeAsync(1_000);

describe("createIntakeSyncCore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("patches a new row into the list in place and highlights it", async () => {
    const { world, sync, fetchList, applyList, highlight } = setup();
    world.server = [{ id: "n", name: "New", status: -2 }, ...world.server];
    sync.onIssue(event([{ i: "n" }]));
    await settle();

    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(fetchList).toHaveBeenCalledWith(SLUG, PROJECT, 10);
    expect(applyList).toHaveBeenCalledTimes(1);
    expect(world.ids).toEqual(["n", "a", "b"]);
    expect(highlight).toHaveBeenCalledTimes(1);
    expect(highlight).toHaveBeenCalledWith("n");
  });

  it("shows a status change and a deletion made elsewhere", async () => {
    const { world, sync, highlight } = setup();
    // b was accepted (it leaves the Open tab), a was deleted
    world.server = [];
    sync.onIssue(event([{ i: "a" }, { i: "b" }]));
    await settle();
    expect(world.ids).toEqual([]);
    expect(world.store.size).toBe(0);
    expect(highlight).not.toHaveBeenCalled();
  });

  it("highlights an edit of another user, not this tab's own", async () => {
    const { world, sync, highlight } = setup();
    world.server = [
      { id: "a", name: "A renamed", status: -2 },
      { id: "b", name: "B renamed", status: -2 },
    ];
    sync.onIssue(
      event([
        { i: "a", a: ["u2"] },
        { i: "b", a: [ME] },
      ])
    );
    await settle();
    expect(highlight.mock.calls).toEqual([["a"]]);
    expect(world.store.get("b")?.name).toBe("B renamed");
  });

  it("makes one request for a burst of events", async () => {
    const { sync, fetchList } = setup();
    sync.onIssue(event([{ i: "a" }]));
    await vi.advanceTimersByTimeAsync(10);
    sync.onIssue(event([{ i: "b" }]));
    await vi.advanceTimersByTimeAsync(10);
    sync.onIssue(event([{ i: "a", t: ["props"] }]));
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it("asks for every loaded page", async () => {
    const { world, sync, fetchList } = setup();
    world.ids = Array.from({ length: 25 }, (_, index) => `i${index}`);
    sync.onIssue(event([{ i: "a" }]));
    await settle();
    expect(fetchList).toHaveBeenCalledWith(SLUG, PROJECT, 25);
  });

  it("ignores other projects, other workspaces, other pages and topics that do not touch a row", async () => {
    const { world, sync, fetchList, fetchOpen } = setup();
    sync.onIssue(event([{ i: "a" }], { p: "p2" }));
    sync.onIssue(event([{ i: "a" }], { w: "ws-2" }));
    sync.onIssue(event([{ i: "a", t: ["comments", "activity"] }]));
    world.pathname = `/${SLUG}/projects/${PROJECT}/issues`;
    sync.onIssue(event([{ i: "a" }]));
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
    expect(fetchOpen).not.toHaveBeenCalled();
  });

  it("does nothing while the page loads, and tries again", async () => {
    const { world, sync, fetchList } = setup();
    world.busy = true;
    sync.onIssue(event([{ i: "a" }]));
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchList).not.toHaveBeenCalled();
    world.busy = false;
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it("drops an answer that belongs to another tab or filter", async () => {
    const { world, sync, fetchList, applyList } = setup();
    fetchList.mockImplementationOnce(async () => {
      world.key = "closed";
      return { rows: [], raw: [] };
    });
    sync.onIssue(event([{ i: "a" }]));
    await settle();
    expect(applyList).not.toHaveBeenCalled();
  });

  it("tries again after a failed request, with the same facts", async () => {
    const { world, sync, fetchList, highlight } = setup();
    world.server = [{ id: "n", name: "New", status: -2 }, ...world.server];
    fetchList.mockRejectedValueOnce(new Error("offline"));
    sync.onIssue(event([{ i: "n" }]));
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(2);
    expect(world.ids).toEqual(["n", "a", "b"]);
    expect(highlight).toHaveBeenCalledWith("n");
  });

  it("keeps the open item while the list no longer has it, and shows its new status", async () => {
    const { world, sync, applyOpen, dropItem } = setup();
    world.search = "?currentTab=open&inboxIssueId=b";
    world.server = [{ id: "a", name: "A", status: -2 }];
    world.openServer = { descriptionHtml: "<p>old</p>", raw: { status: 1 } };
    sync.onIssue(event([{ i: "b" }]));
    await settle();
    expect(world.ids).toEqual(["a", "b"]);
    expect(world.store.has("b")).toBe(true);
    expect(applyOpen).toHaveBeenCalledWith(SLUG, PROJECT, "b", world.openServer, false);
    expect(dropItem).not.toHaveBeenCalled();
  });

  it("takes the open item out when it was deleted", async () => {
    const { world, sync, dropItem } = setup();
    world.search = "?inboxIssueId=b";
    world.server = [{ id: "a", name: "A", status: -2 }];
    world.openServer = undefined;
    sync.onIssue(event([{ i: "b" }]));
    await settle();
    expect(dropItem).toHaveBeenCalledWith(PROJECT, "b");
    expect(world.ids).toEqual(["a"]);
  });

  it("keeps the title the user is typing in the open item", async () => {
    const { world, sync, applyOpen, applyList } = setup();
    world.search = "?inboxIssueId=a";
    world.titleBusy = true;
    world.openServer = { descriptionHtml: "<p>old</p>", raw: {} };
    sync.onIssue(event([{ i: "a", t: ["props"] }]));
    await settle();
    expect(applyOpen).toHaveBeenCalledWith(SLUG, PROJECT, "a", world.openServer, true);
    expect(applyList.mock.calls[0][4]).toBe("a");
  });

  it("refetches only the item and its sections when only they changed", async () => {
    const { world, sync, fetchList, fetchOpen, syncSections } = setup();
    world.search = "?inboxIssueId=a";
    world.openServer = { descriptionHtml: "<p>old</p>", raw: {} };
    sync.onIssue(event([{ i: "a", t: ["comments", "activity"] }]));
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
    expect(fetchOpen).not.toHaveBeenCalled();
    expect(syncSections).toHaveBeenCalledTimes(1);
    expect(sortBy([...syncSections.mock.calls[0][3]])).toEqual(["activity", "comments"]);
  });

  it("applies a remote description to an idle editor and notifies for a busy one", async () => {
    const { world, sync, applyDescription, notifyDescription, clearDescriptionNotice } = setup();
    world.search = "?inboxIssueId=a";
    world.openServer = { descriptionHtml: "<p>new</p>", raw: {} };

    sync.onIssue(event([{ i: "a", t: ["description", "activity"] }]));
    await settle();
    expect(applyDescription).toHaveBeenCalledWith("a", "<p>new</p>");

    world.editor = { storeHtml: "<p>old</p>", editorHtml: "<p>typing</p>", isBusy: true };
    sync.onIssue(event([{ i: "a", t: ["description"] }]));
    await settle();
    expect(notifyDescription).toHaveBeenCalledWith("a", "<p>new</p>", "u2");

    world.editor = { storeHtml: "<p>new</p>", editorHtml: "<p>new</p>", isBusy: false };
    sync.onIssue(event([{ i: "a", t: ["description"] }]));
    await settle();
    expect(clearDescriptionNotice).toHaveBeenCalledWith("a");
  });

  it("retries when a section fails", async () => {
    const { world, sync, syncSections } = setup();
    world.search = "?inboxIssueId=a";
    world.sectionsOk = false;
    sync.onIssue(event([{ i: "a", t: ["comments"] }]));
    await vi.advanceTimersByTimeAsync(160);
    const failedCalls = syncSections.mock.calls.length;
    expect(failedCalls).toBeGreaterThan(1);
    world.sectionsOk = true;
    await settle();
    // the next try succeeded, and nothing is asked after it
    expect(syncSections.mock.calls.length).toBe(failedCalls + 1);
  });

  it("catches up quietly: list and open item, no highlight", async () => {
    const { world, sync, fetchList, fetchOpen, syncSections, highlight } = setup();
    world.search = "?inboxIssueId=a";
    world.server = [{ id: "n", name: "New", status: -2 }, ...world.server];
    world.openServer = { descriptionHtml: "<p>old</p>", raw: {} };
    sync.catchUp();
    await settle();
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(fetchOpen).toHaveBeenCalledTimes(1);
    expect(sortBy([...syncSections.mock.calls[0][3]])).toEqual(["activity", "attachments", "comments", "reactions"]);
    expect(world.ids).toEqual(["n", "a", "b"]);
    expect(highlight).not.toHaveBeenCalled();
  });

  it("does not catch up away from the Intake page", async () => {
    const { world, sync, fetchList } = setup();
    world.pathname = `/${SLUG}/projects/${PROJECT}/issues`;
    sync.catchUp();
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
  });

  it("does not handle entity events, and stops after dispose", async () => {
    const { sync, fetchList } = setup();
    expect(sync.onEntity({ v: 1, w: WS, p: PROJECT, e: "state", ids: ["s"], a: [] })).toBe(false);
    sync.onIssue(event([{ i: "a" }]));
    sync.dispose();
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
    sync.onIssue(event([{ i: "a" }]));
    await settle();
    expect(fetchList).not.toHaveBeenCalled();
  });
});
