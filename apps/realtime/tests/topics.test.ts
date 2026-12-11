/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { activityTopics, KNOWN_FIELDS } from "../src/topics";
import type { Topic } from "../src/types";

const RELATIONS = [
  "blocked_by",
  "blocking",
  "relates_to",
  "duplicate",
  "start_before",
  "start_after",
  "finish_before",
  "finish_after",
  "implemented_by",
  "implements",
];

const CASES: [string | null, Topic[]][] = [
  [null, ["props"]],
  ["name", ["props"]],
  ["description", ["description"]],
  ["parent", ["props", "sub_issues"]],
  ["priority", ["props"]],
  ["state", ["props"]],
  ["target_date", ["props"]],
  ["start_date", ["props"]],
  ["labels", ["props"]],
  ["assignees", ["props"]],
  ["archived_at", ["props"]],
  ["estimate_points", ["props"]],
  ["estimate_categories", ["props"]],
  ["issue", ["props"]],
  ["comment", ["comments"]],
  ["cycles", ["props"]],
  ["modules", ["props"]],
  ["link", ["links", "props"]],
  ["attachment", ["attachments", "props"]],
  ["reaction", ["reactions", "comments"]],
  ["vote", []],
  ...RELATIONS.map((field): [string, Topic[]] => [field, ["relations"]]),
  ["draft", ["props"]],
  ["intake", ["props"]],
];

describe("activityTopics", () => {
  for (const [field, topics] of CASES) {
    test(`field ${field ?? "NULL"}`, () => {
      expect(activityTopics(field)).toEqual([...topics, "activity"]);
    });
  }

  test("the cases cover every field in the table", () => {
    expect(CASES.map(([field]) => field ?? "").toSorted()).toEqual([...KNOWN_FIELDS].toSorted());
  });

  test("an unknown field refreshes the card and the activity", () => {
    expect(activityTopics("something_new")).toEqual(["props", "activity"]);
    expect(activityTopics("constructor")).toEqual(["props", "activity"]);
  });

  // The fields are string literals in the activity task; a new one upstream should be mapped.
  test("every literal field in issue_activities_task.py is mapped", async () => {
    const task = Bun.file(new URL("../../api/plane/bgtasks/issue_activities_task.py", import.meta.url));
    const fields = [...(await task.text()).matchAll(/\bfield="([a-z_]+)"/g)].map((match) => match[1]);
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.filter((field) => field !== "estimate_" && !KNOWN_FIELDS.includes(field))).toEqual([]);
  });
});
