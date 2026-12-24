/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { RELEASE_NOTES } from "./notes";
import { PLANE_VERSION } from "./plane-version";
import { compareVersions, formatDate, fullVersion, newestNote } from "./release-notes";

const timeZone = process.env.TZ;
afterEach(() => {
  if (timeZone === undefined) delete process.env.TZ;
  else process.env.TZ = timeZone;
});

describe("newest note", () => {
  it("is the first of the list", () => {
    expect(newestNote()).toBe(RELEASE_NOTES[0]);
    expect(newestNote([])).toBeUndefined();
  });

  it("completes the version of Plane", () => {
    expect(fullVersion("1.5.1", { version: "lb.8", number: "8", date: "2026-12-24", summary: "" })).toBe("v1.5.1-lb.8");
  });

  it("names the Plane version the images are built from", () => {
    const script = readFileSync(new URL("../../../../lantabura/scripts/build-images.sh", import.meta.url), "utf8");
    expect(/^PLANE_VERSION="v(.*)"$/m.exec(script)?.[1]).toBe(PLANE_VERSION);
  });
});

describe("date", () => {
  it.each(["Pacific/Kiritimati", "Asia/Jakarta", "America/Los_Angeles"])("is the same day in %s", (zone) => {
    process.env.TZ = zone;
    expect(formatDate("2026-12-24")).toBe("24 Desember 2026");
    expect(formatDate("2027-01-01")).toBe("1 Januari 2027");
  });
});

describe("order of versions", () => {
  it("compares numbers, not text", () => {
    expect(compareVersions("lb.10", "lb.9")).toBeGreaterThan(0);
    expect(compareVersions("lb.7", "lb.7.1")).toBeLessThan(0);
    expect(compareVersions("lb.7.1", "lb.8")).toBeLessThan(0);
    expect(compareVersions("lb.8", "lb.8")).toBe(0);
  });

  it("knows what is no version", () => {
    expect(compareVersions("", "lb.8")).toBeUndefined();
    expect(compareVersions("{}", "lb.8")).toBeUndefined();
  });
});

describe("interface text", () => {
  const locales = new URL("../../../../packages/i18n/src/locales/", import.meta.url);
  const strings = (locale: string) =>
    JSON.parse(readFileSync(new URL(`${locale}/common.json`, locales), "utf8")).lantabura.release_notes;

  it("titles a release “Pembaruan 7.1”", () => {
    expect(strings("id").release.replace("{number}", "7.1")).toBe("Pembaruan 7.1");
  });

  it.each(readdirSync(locales))("keeps the placeholders in %s", (locale) => {
    expect(strings(locale).release).toContain("{number}");
    expect(strings(locale).unread_hint).toContain("{label}");
  });
});
