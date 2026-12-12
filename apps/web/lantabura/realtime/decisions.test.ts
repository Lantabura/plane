/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import {
  belongsToLaterPage,
  buildTargetPaths,
  chunk,
  collectIds,
  decideDescription,
  diffPaths,
  findPaths,
  hasCardChange,
  isPartiallyLoaded,
  matchesScope,
  mergeCounts,
  reconcileIds,
  shouldHighlight,
  staleNotificationIds,
} from "./decisions";

describe("reconcileIds (comments, attachments)", () => {
  it("takes the server list, dropping deleted entries and adding new ones", () => {
    expect(reconcileIds(["a", "b"], ["a", "b"], ["a", "c"])).toEqual({ ids: ["a", "c"], removed: ["b"] });
  });

  it("keeps what this tab added while the request ran", () => {
    expect(reconcileIds(["a"], ["a", "new"], ["a"])).toEqual({ ids: ["a", "new"], removed: [] });
  });

  it("does not bring back what this tab removed while the request ran", () => {
    expect(reconcileIds(["a", "b"], ["a"], ["a", "b"])).toEqual({ ids: ["a"], removed: [] });
  });

  it("keeps a deleted comment that is being edited", () => {
    expect(reconcileIds(["a", "b"], ["a", "b"], ["a"], (id) => id === "b")).toEqual({
      ids: ["a", "b"],
      removed: [],
    });
  });
});

describe("board placement", () => {
  const grouped = { todo: ["a", "b"], done: [] };
  const subGrouped = { todo: { high: ["a"], low: ["b"] }, done: { high: ["a"] } };

  it("finds a card in grouped and sub-grouped lists", () => {
    expect(findPaths(grouped, "a")).toEqual([["todo"]]);
    expect(findPaths(subGrouped, "a")).toEqual([
      ["todo", "high"],
      ["done", "high"],
    ]);
    expect(findPaths(undefined, "a")).toEqual([]);
  });

  it("builds the paths a work item belongs to", () => {
    expect(buildTargetPaths("all", undefined, undefined)).toEqual([["all"]]);
    expect(buildTargetPaths("all", ["l1", "l2"], undefined)).toEqual([["l1"], ["l2"]]);
    expect(buildTargetPaths("all", ["todo"], ["high"])).toEqual([["todo", "high"]]);
  });

  it("diffs current and target placement", () => {
    expect(diffPaths([["todo"], ["l1"]], [["l1"], ["done"]])).toEqual({
      add: [["done"]],
      keep: [["l1"]],
      remove: [["todo"]],
    });
  });

  it("leaves a card to a later page only when it sorts behind a partly loaded list", () => {
    expect(belongsToLaterPage(["a", "b", "x"], "x", 5)).toBe(true);
    expect(belongsToLaterPage(["a", "x", "b"], "x", 5)).toBe(false);
    expect(belongsToLaterPage(["a", "b", "x"], "x", 2)).toBe(false);
    expect(belongsToLaterPage(["x"], "x", undefined)).toBe(false);
  });

  it("checks cycle and module membership", () => {
    const issue = { cycle_id: "c1", module_ids: ["m1"] };
    expect(matchesScope(issue, {})).toBe(true);
    expect(matchesScope(issue, { cycleId: "c1" })).toBe(true);
    expect(matchesScope(issue, { cycleId: "c2" })).toBe(false);
    expect(matchesScope(issue, { moduleId: "m1" })).toBe(true);
    expect(matchesScope({ cycle_id: null, module_ids: null }, { moduleId: "m1" })).toBe(false);
  });
});

describe("highlight", () => {
  it("compares only what a card shows", () => {
    const before = { name: "a", label_ids: ["1", "2"], link_count: 0, updated_at: "1" };
    expect(hasCardChange(before, { name: "a", label_ids: ["2", "1"], link_count: undefined, updated_at: "2" })).toBe(
      false
    );
    expect(hasCardChange(before, { ...before, name: "b" })).toBe(true);
    expect(hasCardChange(undefined, before)).toBe(true);
  });

  const base = { me: "me", changed: true, deferred: false };

  it("marks changes of others and of my other devices, not those of this tab", () => {
    expect(shouldHighlight({ ...base, actors: new Set(["other"]) })).toBe(true);
    expect(shouldHighlight({ ...base, actors: new Set(["me"]) })).toBe(true);
    expect(shouldHighlight({ ...base, actors: new Set(["me"]), deferred: true })).toBe(false);
    expect(shouldHighlight({ ...base, actors: new Set(["me", null]), deferred: true })).toBe(true);
    expect(shouldHighlight({ ...base, actors: new Set(["other"]), changed: false })).toBe(false);
    expect(shouldHighlight({ ...base, actors: new Set() })).toBe(false);
  });
});

describe("decideDescription", () => {
  const input = {
    serverHtml: "<p>new</p>",
    storeHtml: "<p>old</p>",
    editorHtml: "<p>old</p>",
    isBusy: false,
    actors: new Set(["other"]),
    me: "me",
    deferred: false,
  };

  it("replaces an idle editor and only notifies a busy one", () => {
    expect(decideDescription(input)).toBe("apply");
    expect(decideDescription({ ...input, isBusy: true })).toBe("notify");
    expect(decideDescription({ ...input, editorHtml: undefined })).toBe("apply");
  });

  it("ignores the echo of this tab's own save", () => {
    expect(decideDescription({ ...input, actors: new Set(["me"]), deferred: true, isBusy: true })).toBe("ignore");
    expect(decideDescription({ ...input, actors: new Set(["me"]), isBusy: true })).toBe("notify");
  });

  it("ignores a description the editor already shows", () => {
    expect(decideDescription({ ...input, editorHtml: " <p>new</p> " })).toBe("ignore");
    expect(decideDescription({ ...input, serverHtml: "", editorHtml: "<p></p>" })).toBe("ignore");
  });

  it("does nothing on a catch-up without news", () => {
    expect(decideDescription({ ...input, actors: new Set(), storeHtml: "<p>new</p>", isBusy: true })).toBe("ignore");
    expect(decideDescription({ ...input, actors: new Set(), isBusy: true })).toBe("notify");
  });
});

describe("staleNotificationIds", () => {
  const input = { before: ["a", "b", "c"], response: ["a"], isComplete: true, selectedId: "c" };

  it("drops what disappeared, except the open one", () => {
    expect(staleNotificationIds(input)).toEqual(["b"]);
  });

  it("drops nothing when the listing is partial", () => {
    expect(staleNotificationIds({ ...input, isComplete: false })).toEqual([]);
  });
});

describe("board catch-up", () => {
  it("collects the loaded ids of any grouping once", () => {
    expect(collectIds({ todo: ["a", "b"], done: ["b", "c"] })).toEqual(["a", "b", "c"]);
    expect(collectIds({ todo: { high: ["a"], low: ["b"] }, done: {} })).toEqual(["a", "b"]);
    expect(collectIds(undefined)).toEqual([]);
  });

  it("splits ids into requests", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe("group counts", () => {
  const counts: Record<string, number> = { todo: 40, done: 1, todo_high: 3 };
  const countAt = ([group, sub]: string[]) => counts[sub ? `${group}_${sub}` : group];

  it("knows when the board holds only some pages", () => {
    expect(isPartiallyLoaded({ todo: ["a"], done: ["b"] }, countAt)).toBe(true);
    expect(isPartiallyLoaded({ todo: Array.from({ length: 40 }, () => "x"), done: ["b"] }, countAt)).toBe(false);
    expect(isPartiallyLoaded({ todo: { high: ["a"] } }, countAt)).toBe(true);
    expect(isPartiallyLoaded({ todo: { high: ["a", "b", "c"] } }, countAt)).toBe(false);
    expect(isPartiallyLoaded(undefined, countAt)).toBe(false);
  });

  it("takes the fresh counts and zeroes groups the response left out", () => {
    expect(mergeCounts({ all: 5, todo: 3, done: 2, done_high: 2 }, { all: 3, todo: 3 })).toEqual({
      all: 3,
      todo: 3,
      done: 0,
      done_high: 0,
    });
  });
});
