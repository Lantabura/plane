/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { describe, expect, it } from "vitest";
import { fetchThroughStore, refetchList } from "./entity-stores";

type TEntry = { id: string; project_id: string; archived_at?: string | null; name?: string };

const entry = (id: string, project_id = "p1", extra: Partial<TEntry> = {}): TEntry => ({ id, project_id, ...extra });

/** Mimics a store fetch: merges the response into the map and returns it. */
const merging = (map: Record<string, TEntry | undefined>, response: TEntry[], onFetch?: () => void) => async () => {
  onFetch?.();
  for (const item of response) map[item.id] = item;
  return response;
};

const store = (map: Record<string, TEntry | undefined>) => ({
  map,
  projectIdOf: (item: TEntry) => item.project_id,
  isOutOfScope: (item: TEntry) => !!item.archived_at,
});

describe("refetchList", () => {
  it("adds new entries, updates changed ones and removes what is gone on the server", async () => {
    const map: Record<string, TEntry | undefined> = {
      a: entry("a", "p1", { name: "old" }),
      b: entry("b"),
    };
    await refetchList(store(map), "p1", merging(map, [entry("a", "p1", { name: "new" }), entry("c")]));
    expect(sortBy(Object.keys(map))).toEqual(["a", "c"]);
    expect(map.a?.name).toBe("new");
  });

  it("leaves other projects alone", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a"), x: entry("x", "p2") };
    await refetchList(store(map), "p1", merging(map, [entry("a")]));
    expect(map.x).toBeDefined();
  });

  it("keeps an entry this tab added while the request was running", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a") };
    await refetchList(
      store(map),
      "p1",
      merging(map, [entry("a")], () => {
        map.local = entry("local");
      })
    );
    expect(sortBy(Object.keys(map))).toEqual(["a", "local"]);
  });

  it("does not remove an entry this tab deleted itself while the request was running", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a"), b: entry("b") };
    await refetchList(
      store(map),
      "p1",
      merging(map, [entry("a"), entry("b")], () => {
        delete map.b;
      })
    );
    // the response still has it, the store re-adds it; nothing is removed on top
    expect(sortBy(Object.keys(map))).toEqual(["a", "b"]);
  });

  it("keeps entries the list never contains, such as archived cycles", async () => {
    const map: Record<string, TEntry | undefined> = {
      a: entry("a"),
      old: entry("old", "p1", { archived_at: "2026-01-01" }),
    };
    await refetchList(store(map), "p1", merging(map, [entry("a")]));
    expect(sortBy(Object.keys(map))).toEqual(["a", "old"]);
  });

  it("removes a cycle that was archived elsewhere, because it is no longer in the list", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a"), b: entry("b") };
    await refetchList(store(map), "p1", merging(map, [entry("a")]));
    expect(map.b).toBeUndefined();
  });

  it("fails when the store swallowed an error, so that the sync retries", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a") };
    await expect(refetchList(store(map), "p1", async () => undefined)).rejects.toThrow();
    expect(map.a).toBeDefined();
  });
});

describe("fetchThroughStore", () => {
  const same = { map: {} as Record<string, TEntry | undefined>, projectIdOf: (item: TEntry) => item.project_id };

  it("takes the entries the store replaced as the response", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a"), b: entry("b"), x: entry("x", "p2") };
    const ids = await fetchThroughStore(
      { ...same, map },
      "p1",
      async () => {
        // the store puts a new object per entry the server returned
        map.a = entry("a");
        map.c = entry("c");
      },
      async () => {
        throw new Error("not needed");
      }
    );
    expect(sortBy(ids.map((item) => item.id))).toEqual(["a", "c"]);
  });

  it("asks the server when nothing was replaced, and an empty answer means an empty list", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a") };
    const ids = await fetchThroughStore(
      { ...same, map },
      "p1",
      async () => undefined,
      async () => []
    );
    expect(ids).toEqual([]);
    await refetchList(store(map), "p1", async () => ids);
    expect(map.a).toBeUndefined();
  });

  it("fails, instead of dropping everything, when the store swallowed an error", async () => {
    const map: Record<string, TEntry | undefined> = { a: entry("a") };
    await expect(
      fetchThroughStore(
        { ...same, map },
        "p1",
        async () => undefined,
        async () => [entry("a")]
      )
    ).rejects.toThrow();
    expect(map.a).toBeDefined();
  });
});
