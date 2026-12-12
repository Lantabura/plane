/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { compareLocale, flatten, isIcu, placeholders } from "../lib/locales";

describe("flatten / placeholders", () => {
  test("flatten uses dot keys and keeps arrays as leaves", () => {
    expect([...flatten({ a: { b: "x", c: { d: "y" } }, e: ["z"] }).keys()]).toEqual(["a.b", "a.c.d", "e"]);
  });
  test("placeholders: {x}, {{x}} and tags", () => {
    expect(placeholders("Hi {name}, {{count}} <b>x</b>")).toEqual(["<b>", "<b>", "{count}", "{name}"]);
  });
  test("isIcu", () => {
    expect(isIcu("{count, plural, one {a} other {b}}")).toBe(true);
    expect(isIcu("{count} items")).toBe(false);
  });
});

describe("compareLocale", () => {
  const en = { common: { a: "A", b: { c: "C {n}" } }, cycle: { x: "X" } };
  test("same keys: no difference", () => {
    const d = compareLocale(en, { common: { a: "a", b: { c: "c {n}" } }, cycle: { x: "x" } });
    expect(d).toEqual({ missingFiles: [], extraFiles: [], missing: [], extra: [], placeholders: [] });
  });
  test("missing key, extra key, missing and extra file, placeholder", () => {
    const d = compareLocale(en, { common: { a: "a", b: { c: "c" }, z: "z" }, other: {} });
    expect(d.missing).toEqual([]);
    expect(d.extra).toEqual(["common.json: z"]);
    expect(d.missingFiles).toEqual(["cycle.json"]);
    expect(d.extraFiles).toEqual(["other.json"]);
    expect(d.placeholders).toHaveLength(1);
    expect(compareLocale(en, { common: { a: "a" }, cycle: { x: "x" } }).missing).toEqual(["common.json: b.c"]);
  });
  test("ICU messages are not compared", () => {
    const d = compareLocale(
      { n: { k: "{c, plural, one {# a} other {# b}}" } },
      { n: { k: "{c, plural, other {# x}}" } }
    );
    expect(d.placeholders).toEqual([]);
  });
});
