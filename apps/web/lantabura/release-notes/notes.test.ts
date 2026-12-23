/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { RELEASE_NOTES } from "./notes";
import { compareVersions } from "./release-notes";

const points = (note: (typeof RELEASE_NOTES)[number]) => [
  ...(note.added ?? []),
  ...(note.improved ?? []),
  ...(note.fixed ?? []),
];

// Words of the people who build Plane, not of the people who use it.
const TECHNICAL =
  /\b(api|backend|frontend|bug|bugfix|cache|commit|component|komponen|database|deploy|docker|endpoint|event|image|lightbox|modal|peek|realtime|refactor|render|request|server|sync|sinkronisasi|toast|upstream)\b/i;

describe("release notes", () => {
  it("are strictly newest first, so every version is there once", () => {
    for (let i = 1; i < RELEASE_NOTES.length; i++) {
      expect(compareVersions(RELEASE_NOTES[i - 1].version, RELEASE_NOTES[i].version)).toBeGreaterThan(0);
      expect(RELEASE_NOTES[i - 1].date >= RELEASE_NOTES[i].date).toBe(true);
    }
  });

  it.each(RELEASE_NOTES.map((note) => [note.version, note] as const))("%s is complete", (_version, note) => {
    expect(note.version).toMatch(/^lb\.\d+(\.\d+)?$/);
    expect(note.version).toBe(`lb.${note.number}`);
    expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${note.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(note.date);
    expect(note.summary.trim()).not.toBe("");
    expect(points(note).length).toBeGreaterThanOrEqual(1);
    expect(points(note).length).toBeLessThanOrEqual(5);
    for (const point of points(note)) expect(point.trim()).not.toBe("");
  });

  it.each(RELEASE_NOTES.map((note) => [note.version, note] as const))("%s reads like plain text", (_version, note) => {
    for (const text of [note.summary, ...points(note)]) {
      expect(text).not.toMatch(TECHNICAL);
      expect(text).not.toMatch(/[—–]/);
      expect(text).toMatch(/\.$/);
    }
  });
});
