/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Usage:
//   bun run lantabura/checks/touchpoints.ts
//   bun run lantabura/checks/touchpoints.ts --upstream-diff v1.5.1..v1.5.2 [--dry-merge]
//
// 1. Every file outside the fork's own paths that contains `lantabura:` is in
//    lantabura/upstream-touchpoints.yml with the right number of marker lines, and every entry exists.
// 2. The upstream files that fork code reads (`dependencies`) still exist and still mention their symbols.
// 3. With --upstream-diff <old>..<new>: which entries changed upstream between two refs, and the share of
//    touchpoints affected (porting signal above 30 %). --dry-merge also simulates the merge of <new> into
//    HEAD (git merge-tree) and reports real conflicts.

import {
  PORTING_THRESHOLD,
  checkDependencies,
  checkMarkers,
  entryFiles,
  parseGrepCounts,
  parseMergeTreeConflicts,
  parseNameStatus,
  upstreamImpact,
} from "./lib/touchpoints";
import type { Fs } from "./lib/touchpoints";
import { parseManifest } from "./lib/manifest";
import { exists, finish, git, newReport, read } from "./lib/common";

const MANIFEST = "lantabura/upstream-touchpoints.yml";
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const report = newReport();
const manifest = parseManifest(read(MANIFEST));
const fs: Fs = { exists, tracked: git(["ls-files"]).out.split("\n").filter(Boolean) };

// `git grep` also searches untracked-but-not-ignored files with --untracked, so a new file is seen before `git add`.
const grep = git(["grep", "-I", "-c", "-F", "--untracked", "lantabura:"]);
if (grep.code > 1) {
  console.error(`FAIL touchpoints: git grep failed: ${grep.err}`);
  process.exit(1);
}
const counts = parseGrepCounts(grep.out);

report.errors.push(...checkMarkers(manifest, counts, fs), ...checkDependencies(manifest, fs, read));

const range = value("--upstream-diff");
if (range !== undefined) {
  const m = /^(.+)\.\.(.+)$/.exec(range);
  if (!m) {
    console.error("FAIL touchpoints: --upstream-diff needs <old>..<new>, for example v1.5.1..v1.5.2");
    process.exit(2);
  }
  const [, oldRef, newRef] = m as unknown as [string, string, string];
  const diff = git(["diff", "--name-status", "-M", `${oldRef}..${newRef}`]);
  if (diff.code !== 0) {
    console.error(
      `FAIL touchpoints: cannot diff ${range}: ${diff.err.trim()}\nFetch the tags first: git fetch upstream --tags`
    );
    process.exit(2);
  }
  const changes = parseNameStatus(diff.out);

  let conflicts: Set<string> | undefined;
  let conflictsOutside: string[] = [];
  if (flag("--dry-merge")) {
    const mt = git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", newRef]);
    if (mt.code > 1) {
      console.error(`FAIL touchpoints: git merge-tree failed (needs git >= 2.38): ${mt.err.trim()}`);
      process.exit(2);
    }
    const files = mt.code === 1 ? parseMergeTreeConflicts(mt.out) : [];
    conflicts = new Set(files);
    const inManifest = new Set(manifest.touchpoints.flatMap((t) => entryFiles(t, fs)));
    conflictsOutside = files.filter((f) => !inManifest.has(f));
  }

  const impact = upstreamImpact(manifest, changes, fs, conflicts);
  report.info.push(`Upstream ${range}: ${changes.length} file(s) changed in total.\n`);
  for (const r of impact.results) {
    const mark = r.state === "unchanged" ? "  ok      " : `  ${r.state.toUpperCase().padEnd(8)}`;
    report.info.push(`${mark}${r.entry}${r.detail ? `  (${r.detail})` : ""}${r.signal ? "" : "  [not counted]"}`);
  }
  const depsChanged = manifest.dependencies.filter((d) => changes.some((c) => c.path === d.file));
  if (depsChanged.length > 0) {
    report.info.push("\nUpstream files the fork only reads, changed upstream (review them, they carry no marker):");
    for (const d of depsChanged) report.info.push(`  ${d.file}  (used by ${d.used_by})`);
  }
  if (conflictsOutside.length > 0) {
    report.warnings.push(`merge conflicts OUTSIDE the manifest (stop and ask): ${conflictsOutside.join(", ")}`);
  }
  const basis = conflicts ? "conflicting, deleted or renamed" : "changed upstream";
  report.info.push(
    `\nTouchpoints ${basis}: ${impact.affected} of ${impact.total} = ${impact.percent} %` +
      `\nPorting signal (above ${PORTING_THRESHOLD} %): ${impact.percent > PORTING_THRESHOLD ? "YES" : "no"}` +
      (conflicts ? "" : "\n(Run again with --dry-merge to count real conflicts instead of every touched file.)")
  );
}

finish(
  "touchpoints",
  `${manifest.touchpoints.length} touchpoint(s) match the marker lines, ${manifest.dependencies.length} dependency file(s) found`,
  report
);
