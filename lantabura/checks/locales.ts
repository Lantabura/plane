/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Usage: bun run lantabura/checks/locales.ts [--locale id]
//
// Keys in packages/i18n/src/locales/en/*.json that are missing in the target locale (default `id`),
// keys that exist only in the target locale, and placeholders ({name}, {{name}}, <tag>) that differ
// from the English text. After an upstream merge, every new English key needs an Indonesian value:
// follow .claude/skills/translate/SKILL.md (with the fork's rules in lantabura/R-ID.md).
//
// `pnpm --filter=@plane/i18n sync:check` covers all locales, plus key collisions between namespaces
// and path conflicts. It needs `pnpm install`, so this script is standalone (only reads JSON) and the
// upgrade skill runs both.

import { readdirSync } from "node:fs";
import { abs, finish, newReport, read } from "./lib/common";
import { compareLocale } from "./lib/locales";
import type { LocaleFiles } from "./lib/locales";

const i = process.argv.indexOf("--locale");
const locale = i >= 0 ? (process.argv[i + 1] ?? "id") : "id";
const DIR = "packages/i18n/src/locales";

const load = (name: string): LocaleFiles => {
  const files: LocaleFiles = {};
  for (const f of readdirSync(abs(DIR, name)).filter((x) => x.endsWith(".json")))
    files[f.replace(/\.json$/, "")] = JSON.parse(read(`${DIR}/${name}/${f}`));
  return files;
};

const report = newReport();
const en = load("en");
const diff = compareLocale(en, load(locale));
const list = (title: string, items: string[]) => {
  if (items.length === 0) return;
  const shown = items.slice(0, 40).map((x) => `${title}: ${x}`);
  if (items.length > 40) shown.push(`${title}: ... and ${items.length - 40} more`);
  report.errors.push(...shown);
};
list(`${locale} lacks file`, diff.missingFiles);
list(`${locale} has an extra file`, diff.extraFiles);
list(`missing in ${locale}`, diff.missing);
list(`only in ${locale}`, diff.extra);
report.warnings.push(...diff.placeholders.slice(0, 40).map((x) => `placeholder mismatch: ${x}`));

finish("locales", `${locale} has the same keys as en (${Object.keys(en).length} files)`, report);
