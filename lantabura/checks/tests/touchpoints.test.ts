/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { globToRegExp, isForkOwned, parseManifest } from "../lib/manifest";
import {
  checkDependencies,
  checkMarkers,
  parseGrepCounts,
  parseMergeTreeConflicts,
  parseNameStatus,
  upstreamImpact,
} from "../lib/touchpoints";

const text = readFileSync(path.join(import.meta.dir, "fixtures/manifest.yml"), "utf8");
const manifest = parseManifest(text);
const tracked = ["src/a.ts", "src/store.ts", "locales/en/common.json", "locales/id/common.json", "lantabura/x.ts"];
const fs = { tracked, exists: (f: string) => tracked.includes(f) };

describe("parseManifest", () => {
  test("reads entries and defaults signal to true", () => {
    expect(manifest.touchpoints.map((t) => t.signal)).toEqual([true, false, true]);
    expect(manifest.dependencies[0]!.symbols).toEqual(["foo", "barMap"]);
  });
  test("lists every problem", () => {
    const bad = "fork_owned: []\ntouchpoints:\n  - file: a\n    glob: b\n    markers: -1\n    feature: nope\n";
    expect(() => parseManifest(bad)).toThrow(/exactly one of file, glob[\s\S]*markers[\s\S]*feature[\s\S]*assumes/);
  });
  test("rejects duplicates", () => {
    const dup = text.replace("glob: locales/**/*.json", "file: src/a.ts");
    expect(() => parseManifest(dup)).toThrow(/duplicate/);
  });
  test("the real manifest is valid", () => {
    const real = readFileSync(path.join(import.meta.dir, "../../upstream-touchpoints.yml"), "utf8");
    expect(parseManifest(real).touchpoints.length).toBeGreaterThan(10);
  });
});

describe("globs and ownership", () => {
  test("** crosses directories, * does not", () => {
    const re = globToRegExp("locales/**/*.json");
    expect(re.test("locales/en/common.json")).toBe(true);
    expect(re.test("locales/a/b/c.json")).toBe(true);
    expect(globToRegExp("a/*.ts").test("a/b/c.ts")).toBe(false);
  });
  test("isForkOwned", () => {
    expect(isForkOwned("lantabura/x/y.ts", ["lantabura/"])).toBe(true);
    expect(isForkOwned("lantabura2/x.ts", ["lantabura/"])).toBe(false);
    expect(isForkOwned("LANTABURA.md", ["LANTABURA.md"])).toBe(true);
  });
});

describe("parseGrepCounts", () => {
  test("path:count lines, last colon wins", () => {
    const m = parseGrepCounts("src/a.ts:2\napps/web/(all)/[x]/layout.tsx:3\n");
    expect(m.get("src/a.ts")).toBe(2);
    expect(m.get("apps/web/(all)/[x]/layout.tsx")).toBe(3);
  });
});

describe("checkMarkers", () => {
  test("clean tree", () => {
    const counts = new Map([
      ["src/a.ts", 2],
      ["lantabura/x.ts", 9],
    ]);
    const errors = checkMarkers({ ...manifest, touchpoints: manifest.touchpoints.slice(0, 2) }, counts, fs);
    expect(errors).toEqual([]);
  });
  test("wrong count, unlisted file, entry without file", () => {
    const counts = new Map([
      ["src/a.ts", 3],
      ["src/new.ts", 1],
      ["LANTABURA.md", 3],
    ]);
    const errors = checkMarkers(manifest, counts, fs);
    expect(errors).toHaveLength(3);
    expect(errors.join("\n")).toContain("src/a.ts: manifest says 2");
    expect(errors.join("\n")).toContain("src/new.ts: 1");
    expect(errors.join("\n")).toContain("src/gone.ts matches no file");
  });
});

const readFoo = () => "export const foo = 1;";

describe("checkDependencies", () => {
  test("missing symbol and missing file", () => {
    const errors = checkDependencies(manifest, fs, readFoo);
    expect(errors).toEqual(['dependency src/store.ts: symbol "barMap" not found (used by lantabura/x.ts)']);
    const none = checkDependencies(manifest, { ...fs, exists: () => false }, readFoo);
    expect(none[0]).toContain("is gone");
  });
});

describe("upstream impact", () => {
  test("parseNameStatus", () => {
    expect(parseNameStatus("M\tsrc/a.ts\nD\tsrc/old.ts\nR087\tsrc/b.ts\tsrc/c.ts\n")).toEqual([
      { status: "M", path: "src/a.ts" },
      { status: "D", path: "src/old.ts" },
      { status: "R", path: "src/b.ts", to: "src/c.ts" },
    ]);
  });
  test("changed, deleted and renamed entries; the glob entry is not counted", () => {
    const changes = parseNameStatus("M\tsrc/a.ts\nM\tlocales/en/common.json\nD\tsrc/gone.ts\n");
    const impact = upstreamImpact(manifest, changes, {
      ...fs,
      tracked: [...tracked, "src/gone.ts"],
      exists: () => true,
    });
    expect(impact.results.map((r) => r.state)).toEqual(["changed", "changed", "deleted"]);
    expect(impact.total).toBe(2);
    expect(impact.affected).toBe(2);
    expect(impact.percent).toBe(100);
  });
  test("with a merge simulation only conflicts, deletions and renames count", () => {
    const changes = parseNameStatus("M\tsrc/a.ts\n");
    const plain = upstreamImpact(manifest, changes, fs, new Set());
    expect(plain.affected).toBe(0);
    const conflicted = upstreamImpact(manifest, changes, fs, new Set(["src/a.ts"]));
    expect(conflicted.results[0]!.state).toBe("conflict");
    expect(conflicted.percent).toBe(50);
  });
  test("parseMergeTreeConflicts reads the file list after the tree id", () => {
    expect(parseMergeTreeConflicts("abc123\nsrc/a.ts\nsrc/b.ts\n\nAuto-merging x\n")).toEqual(["src/a.ts", "src/b.ts"]);
  });
});
