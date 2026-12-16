/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { groupRows } from "../src/grouping";
import { row } from "./helpers";

describe("groupRows: issue events", () => {
  test("one event per project, one item per issue with the union of topics and actors", () => {
    const deliveries = groupRows([
      row("issue_activities", { id: "a1", issueId: "i1", field: "state" }),
      row("issue_activities", { id: "a2", issueId: "i1", field: "comment", actorId: "bob" }),
      row("issue_activities", { id: "a3", issueId: "i2", field: "description" }),
      row("issues", { id: "i3", projectId: "p2" }),
    ]);

    expect(deliveries).toEqual([
      {
        to: { project: "p1" },
        event: "issue",
        data: {
          v: 1,
          w: "w1",
          p: "p1",
          items: [
            { i: "i1", a: ["alice", "bob"], t: ["props", "activity", "comments"] },
            { i: "i2", a: ["alice"], t: ["description", "activity"] },
          ],
        },
      },
      {
        to: { project: "p2" },
        event: "issue",
        data: { v: 1, w: "w1", p: "p2", items: [{ i: "i3", a: ["alice"], t: ["props"] }] },
      },
    ]);
  });

  test("activity actors win over the updated_by of table rows", () => {
    const [delivery] = groupRows([
      row("issues", { id: "i1", actorId: "earlier-editor" }),
      row("issue_activities", { issueId: "i1", field: "comment", actorId: "bob" }),
    ]);
    expect(delivery.data).toMatchObject({
      items: [{ i: "i1", a: ["bob"], t: ["props", "comments", "activity"] }],
    });
  });

  test("a system change has a null actor", () => {
    const [delivery] = groupRows([row("issue_labels", { issueId: "i1", actorId: null })]);
    expect(delivery.data).toMatchObject({ items: [{ i: "i1", a: [null], t: ["props"] }] });
  });

  test("safety-net tables map to the issue they belong to", () => {
    const [delivery] = groupRows([
      row("cycle_issues", { issueId: "i1" }),
      row("module_issues", { issueId: "i2" }),
      row("issue_assignees", { issueId: "i3" }),
      row("issue_comments", { issueId: "i4" }),
      row("issue_links", { issueId: "i5" }),
      row("intake_issues", { issueId: "i6" }),
    ]);
    expect(delivery.data).toMatchObject({
      items: [
        { i: "i1", t: ["props"] },
        { i: "i2", t: ["props"] },
        { i: "i3", t: ["props"] },
        { i: "i4", t: ["comments"] },
        { i: "i5", t: ["links"] },
        { i: "i6", t: ["props"] },
      ],
    });
  });

  test("a parent change also reports the old and the new parent", () => {
    const [delivery] = groupRows([
      row("issue_activities", {
        issueId: "child",
        field: "parent",
        oldIdentifier: "old",
        newIdentifier: "new",
      }),
    ]);
    const t = ["props", "sub_issues", "activity"];
    expect(delivery.data).toMatchObject({
      items: [
        { i: "child", t },
        { i: "old", t },
        { i: "new", t },
      ],
    });
  });

  // The sub-issues endpoint records the child itself as the old parent.
  test("a parent change that names the child or nothing reports each issue once", () => {
    const [delivery] = groupRows([
      row("issue_activities", {
        issueId: "child",
        field: "parent",
        oldIdentifier: "child",
        newIdentifier: "new",
      }),
      row("issue_activities", { id: "a2", issueId: "orphan", field: "parent" }),
    ]);
    expect(delivery.data).toMatchObject({
      items: [{ i: "child" }, { i: "new" }, { i: "orphan" }],
    });
    expect((delivery.data as { items: unknown[] }).items).toHaveLength(3);
  });

  test("identifiers of other fields are not treated as parents", () => {
    const [delivery] = groupRows([
      row("issue_activities", { issueId: "i1", field: "cycles", newIdentifier: "cycle-1" }),
    ]);
    expect((delivery.data as { items: unknown[] }).items).toHaveLength(1);
  });

  test("an activity without an issue is skipped", () => {
    expect(groupRows([row("issue_activities", { issueId: null, field: "draft" })])).toEqual([]);
  });
});

describe("groupRows: other events", () => {
  test("one notification event per receiver and workspace", () => {
    expect(
      groupRows([
        row("notifications", { id: "n1", userId: "bob" }),
        row("notifications", { id: "n2", userId: "bob" }),
        row("notifications", { id: "n3", userId: "carol" }),
      ])
    ).toEqual([
      { to: { user: "bob" }, event: "notification", data: { v: 1, w: "w1" } },
      { to: { user: "carol" }, event: "notification", data: { v: 1, w: "w1" } },
    ]);
  });

  test("entity rows are grouped by project and kind", () => {
    expect(
      groupRows([
        row("states", { id: "s1" }),
        row("states", { id: "s2", actorId: "bob" }),
        row("estimates", { id: "e1" }),
        row("estimate_points", { id: "point", entityId: "e1" }),
        row("project_pages", { id: "link", entityId: "page-1" }),
      ]).map((delivery) => delivery.data)
    ).toEqual([
      { v: 1, w: "w1", p: "p1", e: "state", ids: ["s1", "s2"], a: ["alice", "bob"] },
      { v: 1, w: "w1", p: "p1", e: "estimate", ids: ["e1"], a: ["alice"] },
      { v: 1, w: "w1", p: "p1", e: "page", ids: ["page-1"], a: ["alice"] },
    ]);
  });

  test("projects and workspace-level entities go to the workspace", () => {
    expect(
      groupRows([row("projects", { id: "p9", projectId: "p9" }), row("issue_views", { id: "v1", projectId: null })])
    ).toMatchObject([
      { to: { workspace: "w1" }, data: { p: null, e: "project", ids: ["p9"] } },
      { to: { workspace: "w1" }, data: { p: null, e: "view", ids: ["v1"] } },
    ]);
  });

  test("workspace membership rows send nothing", () => {
    expect(groupRows([row("workspace_members", { userId: "bob", projectId: null })])).toEqual([]);
  });
});
