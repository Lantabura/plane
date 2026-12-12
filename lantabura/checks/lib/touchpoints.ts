/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Manifest, Touchpoint } from "./manifest";
import { globToRegExp, isForkOwned } from "./manifest";

/** Parse the output of `git grep -c`: one `path:count` per line. */
export function parseGrepCounts(out: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of out.split("\n")) {
    const at = line.lastIndexOf(":");
    if (at <= 0) continue;
    const n = Number(line.slice(at + 1));
    if (Number.isInteger(n) && n > 0) counts.set(line.slice(0, at), n);
  }
  return counts;
}

export type Fs = { exists: (file: string) => boolean; tracked: string[] };

const label = (t: Touchpoint) => t.file ?? t.glob ?? "?";

/** Files of one entry that exist in the tree. */
export function entryFiles(t: Touchpoint, fs: Fs): string[] {
  if (t.file !== undefined) return fs.exists(t.file) ? [t.file] : [];
  const re = globToRegExp(t.glob!);
  return fs.tracked.filter((f) => re.test(f));
}

/**
 * Compare the manifest with the marker counts of the tree.
 * `counts`: files that contain `lantabura:` and how many lines do.
 */
export function checkMarkers(manifest: Manifest, counts: Map<string, number>, fs: Fs): string[] {
  const errors: string[] = [];
  const listed = new Set<string>();
  for (const t of manifest.touchpoints) {
    const files = entryFiles(t, fs);
    if (files.length === 0) {
      errors.push(`manifest entry ${label(t)} matches no file (removed or renamed upstream? update the manifest)`);
      continue;
    }
    let total = 0;
    for (const f of files) {
      listed.add(f);
      total += counts.get(f) ?? 0;
    }
    if (total !== t.markers)
      errors.push(`${label(t)}: manifest says ${t.markers} marker(s), the file has ${total} line(s) with "lantabura:"`);
  }
  for (const [file, n] of counts) {
    if (isForkOwned(file, manifest.fork_owned) || listed.has(file)) continue;
    errors.push(`${file}: ${n} "lantabura:" marker line(s) but no manifest entry (add it to upstream-touchpoints.yml)`);
  }
  return errors;
}

/** Dependencies: the upstream file exists and still mentions each symbol. */
export function checkDependencies(manifest: Manifest, fs: Fs, readFile: (f: string) => string): string[] {
  const errors: string[] = [];
  for (const d of manifest.dependencies) {
    if (!fs.exists(d.file)) {
      errors.push(`dependency ${d.file} is gone (used by ${d.used_by}): find where it moved and update the manifest`);
      continue;
    }
    const text = readFile(d.file);
    for (const s of d.symbols) {
      if (!new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text))
        errors.push(`dependency ${d.file}: symbol "${s}" not found (used by ${d.used_by})`);
    }
  }
  return errors;
}

export type Change = { status: string; path: string; to?: string };

/** Parse `git diff --name-status -M`: `M\tpath`, `D\tpath`, `R087\told\tnew`. */
export function parseNameStatus(out: string): Change[] {
  const changes: Change[] = [];
  for (const line of out.split("\n")) {
    if (line.trim() === "") continue;
    const [status, a, b] = line.split("\t");
    if (!status || !a) continue;
    changes.push(status.startsWith("R") ? { status: "R", path: a, to: b } : { status: status.charAt(0), path: a });
  }
  return changes;
}

export type EntryState = "unchanged" | "changed" | "deleted" | "renamed" | "conflict";
export type EntryResult = { entry: string; signal: boolean; state: EntryState; detail: string };

/**
 * State of every manifest entry between two upstream refs.
 * `conflicts`: files that `git merge-tree` reports as conflicting (optional, may be undefined).
 */
export function upstreamImpact(
  manifest: Manifest,
  changes: Change[],
  fs: Fs,
  conflicts?: Set<string>
): { results: EntryResult[]; affected: number; total: number; percent: number } {
  const byPath = new Map(changes.map((c) => [c.path, c]));
  const results: EntryResult[] = [];
  for (const t of manifest.touchpoints) {
    const files = entryFiles(t, fs);
    const hits = (t.file !== undefined ? [t.file] : files).map((f) => byPath.get(f)).filter((c): c is Change => !!c);
    let state: EntryState = "unchanged";
    let detail = "";
    if (hits.some((h) => h.status === "D")) {
      state = "deleted";
      detail = "deleted upstream";
    } else if (hits.some((h) => h.status === "R")) {
      state = "renamed";
      detail = `renamed to ${hits.find((h) => h.status === "R")?.to}`;
    } else if (hits.length > 0) {
      state = "changed";
      detail = hits.length === 1 ? "modified upstream" : `${hits.length} files modified upstream`;
    }
    if (conflicts && files.some((f) => conflicts.has(f))) {
      state = "conflict";
      detail = "merge conflict (git merge-tree)";
    }
    results.push({ entry: label(t), signal: t.signal, state, detail });
  }
  const counted = results.filter((r) => r.signal);
  // Without a merge simulation "affected" = touched upstream; with one = conflicts, deletions, renames.
  const affected = counted.filter((r) =>
    conflicts ? r.state === "conflict" || r.state === "deleted" || r.state === "renamed" : r.state !== "unchanged"
  ).length;
  const total = counted.length;
  return { results, affected, total, percent: total === 0 ? 0 : Math.round((affected / total) * 1000) / 10 };
}

/** Parse `git merge-tree --write-tree --name-only --no-messages`: oid, then conflicted paths. */
export function parseMergeTreeConflicts(out: string): string[] {
  const lines = out.split("\n");
  const files: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.trim() === "") break;
    files.push(line.trim());
  }
  return files;
}

export const PORTING_THRESHOLD = 30;
