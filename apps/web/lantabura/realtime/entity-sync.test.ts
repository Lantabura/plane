/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TIssue } from "@plane/types";
import { createEntitySync, ENTITY_KINDS, findUnknownReferences, toEntityKind } from "./entity-sync";
import type { TEntityAdapter, TEntityAdapters, TEntityKind } from "./entity-sync";

type TFake = TEntityAdapter & {
  known: Set<string>;
  loaded: Set<string>;
  refetch: ReturnType<typeof vi.fn>;
  /** what the next refetch brings in */
  server: string[];
};

const fakeAdapter = (loaded: string[] = ["p1"], known: string[] = []): TFake => {
  const adapter: TFake = {
    known: new Set(known),
    loaded: new Set(loaded),
    server: [],
    isLoaded: (projectId) => adapter.loaded.has(projectId),
    isKnown: (_projectId, id) => adapter.known.has(id),
    loadedProjectIds: () => [...adapter.loaded],
    refetch: vi.fn(async () => {
      for (const id of adapter.server) adapter.known.add(id);
    }),
  };
  return adapter;
};

const setup = (overrides: Partial<Record<TEntityKind, TFake>> = {}) => {
  const adapters = Object.fromEntries(ENTITY_KINDS.map((kind) => [kind, overrides[kind] ?? fakeAdapter()])) as Record<
    TEntityKind,
    TFake
  >;
  const slug = { current: "ws" as string | undefined };
  const sync = createEntitySync({ adapters: adapters as TEntityAdapters, getWorkspaceSlug: () => slug.current });
  return { adapters, sync, slug };
};

/** A promise the test settles by hand. */
const deferred = () => {
  const handle = { resolve: () => undefined as void };
  const promise = new Promise<void>((done) => {
    handle.resolve = done;
  });
  return { promise, resolve: () => handle.resolve() };
};

const issue = (extra: Partial<TIssue> = {}) =>
  ({ id: "i1", project_id: "p1", state_id: "s1", label_ids: [], module_ids: [], assignee_ids: [], ...extra }) as TIssue;

describe("toEntityKind", () => {
  it("handles states, labels, cycles, modules and members only", () => {
    expect(["state", "label", "cycle", "module", "member", "estimate"].map(toEntityKind)).toEqual([
      "state",
      "label",
      "cycle",
      "module",
      "member",
      "estimate",
    ]);
    for (const other of ["view", "page", "project", "nonsense"]) {
      expect(toEntityKind(other)).toBeUndefined();
    }
  });
});

describe("createEntitySync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refetches the whole list after the debounce", async () => {
    const { sync, adapters } = setup();
    sync.request("state", "p1");
    await vi.advanceTimersByTimeAsync(299);
    expect(adapters.state.refetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(adapters.state.refetch).toHaveBeenCalledExactlyOnceWith("ws", "p1");
  });

  it("turns ten rapid events into one request", async () => {
    const { sync, adapters } = setup();
    for (let index = 0; index < 10; index++) {
      sync.request("label", "p1");
      // oxlint-disable-next-line no-await-in-loop -- time has to pass between the events
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(1_000);
    expect(adapters.label.refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps one request in flight per key and adds a single trailing one", async () => {
    const adapter = fakeAdapter();
    const first = deferred();
    adapter.refetch.mockImplementationOnce(() => first.promise);
    const { sync } = setup({ cycle: adapter });

    sync.request("cycle", "p1");
    await vi.advanceTimersByTimeAsync(300);
    expect(adapter.refetch).toHaveBeenCalledTimes(1);

    for (let index = 0; index < 5; index++) sync.request("cycle", "p1");
    await vi.advanceTimersByTimeAsync(2_000);
    // still waiting for the first response
    expect(adapter.refetch).toHaveBeenCalledTimes(1);

    first.resolve();
    await vi.advanceTimersByTimeAsync(300);
    expect(adapter.refetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(adapter.refetch).toHaveBeenCalledTimes(2);
  });

  it("keeps kinds and projects apart", async () => {
    const { sync, adapters } = setup({ module: fakeAdapter(["p1", "p2"]) });
    sync.request("state", "p1");
    sync.request("module", "p1");
    sync.request("module", "p2");
    await vi.advanceTimersByTimeAsync(300);
    expect(adapters.state.refetch).toHaveBeenCalledTimes(1);
    expect(adapters.module.refetch.mock.calls.map(([, projectId]) => projectId)).toEqual(["p1", "p2"]);
    expect(adapters.label.refetch).not.toHaveBeenCalled();
  });

  it("does not load a list this tab never loaded", async () => {
    const { sync, adapters } = setup({ state: fakeAdapter([]) });
    sync.request("state", "p1");
    sync.checkReferences(issue({ state_id: "unknown" }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(adapters.state.refetch).not.toHaveBeenCalled();
  });

  it("drops a request when the list is unloaded or the workspace is gone before it runs", async () => {
    const { sync, adapters, slug } = setup();
    sync.request("state", "p1");
    adapters.state.loaded.clear();
    await vi.advanceTimersByTimeAsync(300);
    expect(adapters.state.refetch).not.toHaveBeenCalled();

    adapters.state.loaded.add("p1");
    slug.current = undefined;
    sync.request("state", "p1");
    await vi.advanceTimersByTimeAsync(300);
    expect(adapters.state.refetch).not.toHaveBeenCalled();
  });

  it("retries a failed refetch a limited number of times", async () => {
    const adapter = fakeAdapter();
    adapter.refetch.mockRejectedValue(new Error("offline"));
    const { sync } = setup({ member: adapter });
    sync.request("member", "p1");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(adapter.refetch).toHaveBeenCalledTimes(3);
  });

  it("refreshAll covers every loaded project of every kind", async () => {
    const { sync, adapters } = setup({ label: fakeAdapter(["p1", "p2"]) });
    sync.refreshAll();
    await vi.advanceTimersByTimeAsync(300);
    expect(adapters.state.refetch).toHaveBeenCalledTimes(1);
    expect(adapters.label.refetch).toHaveBeenCalledTimes(2);
    expect(adapters.member.refetch).toHaveBeenCalledTimes(1);
  });

  it("stops everything when disposed", async () => {
    const { sync, adapters } = setup();
    sync.request("state", "p1");
    sync.dispose();
    sync.request("state", "p1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(adapters.state.refetch).not.toHaveBeenCalled();
  });
});

describe("findUnknownReferences", () => {
  it("lists ids that the loaded lists do not have", () => {
    const { adapters } = setup({
      state: fakeAdapter(["p1"], ["s1"]),
      label: fakeAdapter(["p1"], ["l1"]),
      module: fakeAdapter(["p1"], []),
      member: fakeAdapter(["p1"], ["u1"]),
    });
    const unknown = findUnknownReferences(
      issue({
        state_id: "s2",
        label_ids: ["l1", "l2"],
        cycle_id: "c1",
        module_ids: ["m1"],
        assignee_ids: ["u1", "u2"],
      }),
      adapters as TEntityAdapters
    );
    expect(unknown).toEqual({ state: ["s2"], label: ["l2"], cycle: ["c1"], module: ["m1"], member: ["u2"] });
  });

  it("skips kinds that are not loaded and work items without references", () => {
    const { adapters } = setup({ label: fakeAdapter([]), cycle: fakeAdapter(["p1"], ["c1"]) });
    expect(findUnknownReferences(issue({ label_ids: ["l9"], cycle_id: "c1", state_id: null }), adapters)).toEqual({});
  });
});

describe("safety net: a work item with an id the store does not know", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // the entity event is dropped: only the work item event arrives, and it already names the new state
  it("refetches the list although no entity event came, and the state is known afterwards", async () => {
    const states = fakeAdapter(["p1"], ["todo"]);
    states.server = ["todo", "qa"];
    const { sync } = setup({ state: states });

    sync.checkReferences(issue({ state_id: "qa" }));
    expect(states.isKnown("p1", "qa")).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(states.refetch).toHaveBeenCalledTimes(1);
    expect(states.isKnown("p1", "qa")).toBe(true);
  });

  it("coalesces many work items that name the same new label into one request", async () => {
    const labels = fakeAdapter(["p1"], []);
    labels.server = ["new"];
    const { sync } = setup({ label: labels });
    for (let index = 0; index < 20; index++) sync.checkReferences(issue({ id: `i${index}`, label_ids: ["new"] }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(labels.refetch).toHaveBeenCalledTimes(1);
  });

  it("does not ask again for an id the server confirmed missing, until an entity event arrives", async () => {
    const members = fakeAdapter(["p1"], ["u1"]);
    const { sync } = setup({ member: members });

    // a former project member is still assigned
    sync.checkReferences(issue({ assignee_ids: ["gone"] }));
    await vi.advanceTimersByTimeAsync(300);
    expect(members.refetch).toHaveBeenCalledTimes(1);

    sync.checkReferences(issue({ assignee_ids: ["gone"] }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(members.refetch).toHaveBeenCalledTimes(1);

    sync.request("member", "p1");
    await vi.advanceTimersByTimeAsync(300);
    expect(members.refetch).toHaveBeenCalledTimes(2);
    sync.checkReferences(issue({ assignee_ids: ["gone"] }));
    await vi.advanceTimersByTimeAsync(300);
    expect(members.refetch).toHaveBeenCalledTimes(3);
  });

  it("does not mark an id missing that arrived while the request was running", async () => {
    const states = fakeAdapter(["p1"], ["todo"]);
    const first = deferred();
    states.refetch.mockImplementationOnce(() => first.promise);
    const { sync } = setup({ state: states });

    sync.checkReferences(issue({ state_id: "a" }));
    await vi.advanceTimersByTimeAsync(300);
    // the response of the first request predates this state
    sync.checkReferences(issue({ state_id: "b" }));
    states.server = ["b"];
    first.resolve();
    await vi.advanceTimersByTimeAsync(300);
    expect(states.refetch).toHaveBeenCalledTimes(2);
    expect(states.isKnown("p1", "b")).toBe(true);

    sync.checkReferences(issue({ state_id: "b" }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(states.refetch).toHaveBeenCalledTimes(2);
  });
});

describe("ensureLoaded", () => {
  it("loads the lists a project never had, once, and leaves loaded ones alone", async () => {
    const loaded = new Set<string>(["label"]);
    const refetch = vi.fn(async () => undefined);
    const adapter = (kind: string): TEntityAdapter => ({
      isLoaded: () => loaded.has(kind),
      isKnown: () => true,
      loadedProjectIds: () => [],
      refetch,
    });
    const adapters = Object.fromEntries(ENTITY_KINDS.map((kind) => [kind, adapter(kind)])) as TEntityAdapters;
    const sync = createEntitySync({ adapters, getWorkspaceSlug: () => "acme" });
    sync.ensureLoaded("p9", ["state", "label", "cycle"]);
    sync.ensureLoaded("p9", ["state", "label", "cycle"]);
    await Promise.resolve();
    expect(refetch).toHaveBeenCalledTimes(2);
    expect(refetch).toHaveBeenCalledWith("acme", "p9");
  });
});
