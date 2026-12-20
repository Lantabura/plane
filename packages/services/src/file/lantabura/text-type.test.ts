/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { getTextFallbackType } from "./text-type";

describe("getTextFallbackType", () => {
  it.each([
    [{ name: "notes.txt", type: "text/plain" }, "text/plain"],
    [{ name: "data.csv", type: "text/csv" }, "text/csv"],
    [{ name: "export.csv", type: "application/vnd.ms-excel" }, "text/csv"],
    [{ name: "README.md", type: "" }, "text/markdown"],
    [{ name: "config.JSON", type: "" }, "application/json"],
    [{ name: "dump.sql", type: "" }, "application/x-sql"],
    [{ name: "feed.xml", type: "application/xml" }, "application/xml"],
    [{ name: "page.txt", type: "text/plain; charset=utf-8" }, "text/plain"],
  ])("names a text file %j", (file, expected) => {
    expect(getTextFallbackType(file)).toBe(expected);
  });

  it.each([
    [{ name: "logo.svg", type: "image/svg+xml" }],
    [{ name: "index.html", type: "text/html" }],
    [{ name: "run.exe", type: "application/x-msdownload" }],
    [{ name: "noextension", type: "" }],
    [{ name: "archive.bin", type: "application/octet-stream" }],
  ])("leaves anything else unknown %j", (file) => {
    expect(getTextFallbackType(file)).toBe("");
  });
});
