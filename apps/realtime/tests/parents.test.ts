/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { PollingChangeSource } from "../src/change-source";
import { groupRows } from "../src/grouping";
import { ParentIndex } from "../src/parents";
import type { ChangeRow, IssueData } from "../src/types";
import { row } from "./helpers";

const topicsOf = (rows: ChangeRow[]) =>
  Object.fromEntries(
    groupRows(rows).flatMap((delivery) => (delivery.data as IssueData).items.map((item) => [item.i, item.t]))
  );

const child = (parentId: string | null, ts = 1_000_000n) => row("issues", { id: "child", parentId, ts });

describe("sub work items", () => {
  test("a changed sub work item refreshes its parent's list", () => {
    expect(topicsOf(new ParentIndex().annotate([child("parent")]))).toEqual({
      child: ["props"],
      parent: ["sub_issues"],
    });
  });

  test("the previous parent refreshes after a move and after a removal", () => {
    const index = new ParentIndex();
    index.annotate([child("a")]);
    expect(topicsOf(index.annotate([child("b")]))).toEqual({ child: ["props"], a: ["sub_issues"], b: ["sub_issues"] });
    expect(topicsOf(index.annotate([child(null)]))).toEqual({ child: ["props"], b: ["sub_issues"] });
    // nothing left to tell once it has no parent
    expect(topicsOf(index.annotate([child(null)]))).toEqual({ child: ["props"] });
  });

  test("rows of other tables keep the index as it is", () => {
    const index = new ParentIndex();
    index.annotate([child("a")]);
    index.annotate([row("issue_labels", { id: "child", issueId: "child" })]);
    expect(topicsOf(index.annotate([child("a")]))).toEqual({ child: ["props"], a: ["sub_issues"] });
  });

  test("parents known at startup are loaded before the first poll, and a failed load is retried", async () => {
    const index = new ParentIndex();
    let loads = 0;
    let moved: ChangeRow[] = [];
    const reader = index.preload({ now: async () => 10_000_000n, changesSince: async () => moved }, async () => {
      if (++loads === 1) throw new Error("database down");
      return [["child", "old"]];
    });
    const source = new PollingChangeSource(reader, { pollMs: 1500 });
    const batches: ChangeRow[][] = [];
    source.listen((rows) => void batches.push(index.annotate(rows)));

    await source.tick();
    expect(source.lastPollOk).toBe(0);

    moved = [child("new", 9_000_000n)];
    await source.tick();
    await source.tick();
    expect(loads).toBe(2);
    expect(batches).toHaveLength(1);
    expect(topicsOf(batches[0])).toEqual({ child: ["props"], new: ["sub_issues"], old: ["sub_issues"] });
  });
});
