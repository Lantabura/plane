/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Usage: bun run lantabura/checks/branding.ts
//
// Plane's own commercial and promotional interface stays hidden (lantabura/ui-ux/FEEDBACK-3.md). Fails when
// apps/web could show it again, usually after an upstream merge:
//   a. a new file imports a commercial component, or upstream adds a file with a commercial name;
//   b. a file mentions one of Plane's commercial, social or support addresses more often than before;
//   c. a teaser that upstream ships switched off could wake up;
//   d. one of the fork's hides is undone.
// a and b compare with lantabura/checks/branding.yml.

import { abs, exists, finish, git, newReport, read } from "./lib/common";
import {
  checkDeactivateText,
  checkDormant,
  checkHides,
  checkImporters,
  checkLinks,
  checkNames,
  parseBaseline,
  stripComments,
} from "./lib/branding";
import type { Sources } from "./lib/branding";

const LOCALES = "packages/i18n/src/locales";
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json|webmanifest|html|css)$/;
const SCANNED = /^(?:apps\/web|packages\/[^/]+\/src)\//;
const NOT_SCANNED =
  /\.(?:test|spec)\.[jt]sx?$|\/(?:__tests__|tests|dist|build)\/|\.generated\.ts$|^packages\/i18n\/src\/locales\//;

const report = newReport();
const baseline = parseBaseline(read("lantabura/checks/branding.yml"));

// Untracked files too, so a new file is seen before `git add`.
const ls = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "apps/web", "packages"]);
if (ls.code !== 0) {
  console.error(`FAIL branding: git ls-files failed: ${ls.err}`);
  process.exit(1);
}
const files = [...new Set(ls.out.split("\0"))].filter(
  (f) => SCANNED.test(f) && SOURCE_FILE.test(f) && !NOT_SCANNED.test(f) && exists(f)
);
const entries = await Promise.all(
  files.map(async (f): Promise<[string, string]> => {
    const text = await Bun.file(abs(f)).text();
    return [f, /\.[cm]?[jt]sx?$/.test(f) ? stripComments(text) : text];
  })
);
const sources: Sources = new Map(entries);

const links = checkLinks(sources, baseline.links);
report.warnings.push(...links.warnings);
report.errors.push(
  ...checkImporters(sources, baseline.components),
  ...checkNames(sources, baseline),
  ...links.errors,
  ...checkDormant(sources),
  ...checkHides(sources),
  ...checkDeactivateText({
    en: JSON.parse(read(`${LOCALES}/en/common.json`)),
    id: JSON.parse(read(`${LOCALES}/id/common.json`)),
  })
);

finish(
  "branding",
  `${baseline.components.length} commercial components stay hidden, ${baseline.links.length} files with known links (${files.length} files read)`,
  report
);
