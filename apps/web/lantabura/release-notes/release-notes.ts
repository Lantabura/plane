/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { RELEASE_NOTES } from "./notes";
import type { ReleaseNote } from "./notes";

const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export const newestNote = (notes: readonly ReleaseNote[] = RELEASE_NOTES): ReleaseNote | undefined => notes[0];

/** "1.5.1" → "v1.5.1-lb.8". */
export function fullVersion(planeVersion: string, note = newestNote()): string {
  return note ? `v${planeVersion}-${note.version}` : `v${planeVersion}`;
}

/** "2026-12-24" → "24 Desember 2026". Works on the text, so the time zone of the browser cannot shift the day. */
export function formatDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** Below 0 when `a` is older than `b`: "lb.7" < "lb.7.1" < "lb.10". Undefined when one of them is no version. */
export function compareVersions(a: string, b: string): number | undefined {
  const [left, right] = [a, b].map((version) => /^lb\.(\d+)(?:\.(\d+))?$/.exec(version));
  if (!left || !right) return undefined;
  return Number(left[1]) - Number(right[1]) || Number(left[2] ?? 0) - Number(right[2] ?? 0);
}
