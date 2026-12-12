/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  classify,
  estimateTypes,
  extractActivityWrites,
  matchParen,
  parseTopicUnion,
  relationNames,
  resolveFields,
  splitArgs,
} from "../lib/topics";

const fixture = (name: string) => readFileSync(path.join(import.meta.dir, "fixtures", name), "utf8");

describe("matchParen / splitArgs", () => {
  test("skips parens inside strings and comments", () => {
    const text = 'f(a="x)", b=g(1, 2)  # )\n)';
    expect(matchParen(text, 1)).toBe(text.length - 1);
  });
  test("splits at top-level commas only", () => {
    expect(splitArgs('a=1, b=f(2, 3), c="x,y"')).toEqual(["a=1", "b=f(2, 3)", 'c="x,y"']);
  });
});

describe("classify", () => {
  test("absent, literal, prefix, relation, conditional literals, dynamic", () => {
    expect(classify(undefined)).toEqual({ kind: "null" });
    expect(classify('"name"')).toEqual({ kind: "literal", values: ["name"] });
    expect(classify('"estimate_" + x.type')).toEqual({ kind: "prefix", prefix: "estimate_" });
    expect(classify('requested_data.get("relation_type")')).toEqual({ kind: "relation" });
    expect(classify('"removed" if a is None else "updated"')).toEqual({
      kind: "literal",
      values: ["removed", "updated"],
    });
    expect(classify("compute(1, 2)")).toEqual({ kind: "dynamic", text: "compute(1, 2)" });
  });
});

describe("extractActivityWrites", () => {
  const writes = extractActivityWrites(fixture("activities.py"));
  test("finds writes and ignores queries", () => {
    expect(writes).toHaveLength(7);
  });
  test("reads field and verb", () => {
    expect(writes[0]).toMatchObject({
      field: { kind: "literal", values: ["name"] },
      verb: { kind: "literal", values: ["updated"] },
    });
    expect(writes[1]!.field).toEqual({ kind: "prefix", prefix: "estimate_" });
    expect(writes[1]!.verb).toEqual({ kind: "literal", values: ["removed", "updated"] });
  });
  test("a write without field is the NULL field (created the issue)", () => {
    expect(writes.find((w) => w.field.kind === "null")?.verb).toEqual({ kind: "literal", values: ["created"] });
  });
});

describe("resolveFields", () => {
  const writes = extractActivityWrites(fixture("activities.py"));
  const relations = ["blocked_by", "blocking", "relates_to"];
  const { uses, unresolved } = resolveFields(
    writes,
    relations,
    ["name", "estimate_points"],
    ["points", "categories", "time"]
  );
  test("expands relations and estimate types", () => {
    for (const f of ["blocked_by", "blocking", "relates_to", "estimate_points", "estimate_categories", "estimate_time"])
      expect(uses.has(f)).toBe(true);
  });
  test("keeps the verbs of a field, and marks a dynamic verb", () => {
    expect([...uses.get("name")!.verbs]).toEqual(["updated"]);
    expect([...uses.get("intake")!.verbs]).toEqual(["<dynamic>"]);
  });
  test("an expression it cannot read is reported, not dropped", () => {
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]!.text).toBe("compute_field(1, 2)");
  });
});

describe("source readers", () => {
  test("relationNames", () => {
    const mapper = `def get_inverse_relation(relation_type):\n    relation_mapping = {\n        "a": "b",\n        "b": "a",\n    }\n    return relation_mapping.get(relation_type, relation_type)\n`;
    const issue = `class IssueRelationChoices(models.TextChoices):\n    DUPLICATE = "duplicate", "Duplicate"\n    X = "x", "X"\n\n\nIssueRelationChoices._RELATION_PAIRS = (\n    ("x", "y"),\n)\n`;
    expect(relationNames(mapper, issue)).toEqual(["a", "b", "duplicate", "x", "y"]);
  });
  test("estimateTypes", () => {
    expect(
      estimateTypes(
        'class EstimateType(models.TextChoices):\n    CATEGORIES = "categories", "Categories"\n    POINTS = "points", "Points"\n\nclass Estimate:\n    pass\n'
      )
    ).toEqual(["categories", "points"]);
  });
  test("parseTopicUnion", () => {
    expect(parseTopicUnion('export type Topic =\n  | "props"\n  | "sub_issues";\nexport type X = "no";')).toEqual([
      "props",
      "sub_issues",
    ]);
  });
});
