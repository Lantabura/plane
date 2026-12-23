/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TIssue, TIssueOrderByOptions, TIssuesResponse } from "@plane/types";
import { missingCopies, placeCopyOnTop, putCopiesFirst, resetCopies } from "./copy-on-top";

const response = (results: Partial<TIssue>[]) => ({ results }) as unknown as TIssuesResponse;

const place = (
  id: string,
  { grouped, orderBy = "-priority" }: { grouped?: object; orderBy?: TIssueOrderByOptions } = {},
  fetchLowest = () => Promise.resolve(response([{ id: "low", sort_order: 500 }]))
) => {
  const saveSortOrder = vi.fn(() => Promise.resolve());
  const store = {
    groupedIssueIds: grouped,
    orderBy,
    issuesSortWithOrderBy: putCopiesFirst,
  };
  return placeCopyOnTop({ copy: { id } as TIssue, store, fetchLowest, saveSortOrder }).then(() => saveSortOrder);
};

beforeEach(resetCopies);

describe("putCopiesFirst", () => {
  it("leaves a list without copies as it is", async () => {
    await place("x");
    const ids = ["a", "b"];
    expect(putCopiesFirst(ids, "-created_at")).toBe(ids);
  });

  it("puts the newest copy first, under every sorting but the manual one", async () => {
    await place("x");
    await place("y");
    for (const key of ["-created_at", "priority", "target_date", undefined] as const)
      expect(putCopiesFirst(["a", "x", "b", "y"], key)).toEqual(["y", "x", "a", "b"]);
    expect(putCopiesFirst(["a", "x", "b", "y"], "sort_order")).toEqual(["a", "x", "b", "y"]);
  });
});

describe("missingCopies", () => {
  it("names the copies that no list or lane holds", async () => {
    await place("x");
    await place("y");
    expect(missingCopies({ todo: ["a"], lanes: { high: ["x"] } })).toEqual(["y"]);
    expect(missingCopies(undefined)).toEqual([]);
  });
});

describe("placeCopyOnTop", () => {
  it("moves the copy in every list and lane that holds it", async () => {
    const grouped = { todo: ["a", "x"], lanes: { high: ["b", "x"], low: ["c"] } };
    await place("x", { grouped });
    expect(grouped).toEqual({ todo: ["x", "a"], lanes: { high: ["x", "b"], low: ["c"] } });
  });

  it("saves a place above the lowest sort order, also below zero", async () => {
    expect(await place("x")).toHaveBeenCalledWith(-9500);
  });

  it("saves nothing when the copy is already the first", async () => {
    const save = await place("x", {}, () => Promise.resolve(response([{ id: "x", sort_order: 1 }])));
    expect(save).not.toHaveBeenCalled();
  });

  it("does not fail when the place cannot be saved", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await place("x", {}, () => Promise.reject(new Error("offline")));
    expect(log).toHaveBeenCalledOnce();
    expect(putCopiesFirst(["a", "x"], "-priority")).toEqual(["x", "a"]);
    log.mockRestore();
  });
});
