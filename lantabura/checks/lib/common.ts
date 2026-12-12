/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Repository root (this file is lantabura/checks/lib/common.ts). */
export const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

export const abs = (...parts: string[]) => path.join(REPO_ROOT, ...parts);
export const read = (rel: string) => readFileSync(abs(rel), "utf8");
export const exists = (rel: string) => existsSync(abs(rel));

export type Report = { errors: string[]; warnings: string[]; info: string[] };
export const newReport = (): Report => ({ errors: [], warnings: [], info: [] });

/** Run git in the repository root. Returns stdout and exit code; never throws. */
export function git(args: string[]): { out: string; code: number; err: string } {
  const res = Bun.spawnSync(["git", ...args], { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" });
  return { out: res.stdout.toString(), err: res.stderr.toString(), code: res.exitCode ?? 1 };
}

/**
 * Print a report and exit. Exit code 1 when there are errors (or warnings with `strict`).
 * Without errors a single line `OK <name>: <summary>` is printed (plus warnings, if any).
 */
export function finish(name: string, summary: string, report: Report, opts: { strict?: boolean } = {}): never {
  const failed = report.errors.length > 0 || (opts.strict === true && report.warnings.length > 0);
  for (const line of report.info) console.log(line);
  if (report.warnings.length > 0) {
    console.log(`\nWARNINGS (${report.warnings.length})${opts.strict ? " [strict: these fail the check]" : ""}:`);
    for (const w of report.warnings) console.log(`  - ${w}`);
  }
  if (report.errors.length > 0) {
    console.log(`\nERRORS (${report.errors.length}):`);
    for (const e of report.errors) console.log(`  - ${e}`);
  }
  if (failed) {
    console.log(`\nFAIL ${name}: ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
    process.exit(1);
  }
  console.log(`OK ${name}: ${summary}${report.warnings.length ? ` (${report.warnings.length} warning(s))` : ""}`);
  process.exit(0);
}
