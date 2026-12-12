/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Dot-notation keys and string values of a parsed locale file (same flattening as packages/i18n/scripts). */
export function flatten(obj: Record<string, unknown>, prefix = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      for (const [ck, cv] of flatten(v as Record<string, unknown>, key)) out.set(ck, cv);
    } else out.set(key, v);
  }
  return out;
}

/** True for ICU `{count, plural, ...}` / `select` messages: their bodies differ between languages by design. */
export const isIcu = (value: string) => /\{[^{}]*,\s*(plural|select|selectordinal)\s*,/.test(value);

/** `{name}`, `{{name}}` and `<tag>` tokens of a string, sorted. */
export function placeholders(value: string): string[] {
  const tokens = [...value.matchAll(/\{\{?\s*([\w.]+)\s*(?:,|\}\}?)|<\/?(\w+)[^>]*>/g)].map((m) =>
    m[1] ? `{${m[1]}}` : `<${m[2]}>`
  );
  return tokens.toSorted();
}

export type LocaleFiles = Record<string, Record<string, unknown>>; // namespace -> parsed JSON

export type LocaleDiff = {
  missingFiles: string[];
  extraFiles: string[];
  missing: string[];
  extra: string[];
  placeholders: string[];
};

/** Compare one locale with the English source, per namespace file. */
export function compareLocale(en: LocaleFiles, other: LocaleFiles): LocaleDiff {
  const diff: LocaleDiff = { missingFiles: [], extraFiles: [], missing: [], extra: [], placeholders: [] };
  for (const ns of Object.keys(en)) if (!(ns in other)) diff.missingFiles.push(`${ns}.json`);
  for (const ns of Object.keys(other)) if (!(ns in en)) diff.extraFiles.push(`${ns}.json`);
  for (const [ns, enData] of Object.entries(en)) {
    const otherData = other[ns];
    if (!otherData) continue;
    const a = flatten(enData);
    const b = flatten(otherData);
    for (const [key, enValue] of a) {
      if (!b.has(key)) {
        diff.missing.push(`${ns}.json: ${key}`);
        continue;
      }
      const value = b.get(key);
      if (typeof enValue === "string" && typeof value === "string" && !isIcu(enValue) && !isIcu(value)) {
        if (placeholders(enValue).join() !== placeholders(value).join())
          diff.placeholders.push(
            `${ns}.json: ${key}: en has [${placeholders(enValue).join(" ")}], other has [${placeholders(value).join(" ")}]`
          );
      }
    }
    for (const key of b.keys()) if (!a.has(key)) diff.extra.push(`${ns}.json: ${key}`);
  }
  return diff;
}
