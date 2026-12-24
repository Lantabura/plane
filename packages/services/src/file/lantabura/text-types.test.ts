/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { getFileMetaDataForUpload } from "../helper";

// The text types the fork adds to upstream's list in helper.ts.
describe("text types of the fork", () => {
  it.each([
    ["app.log", "2026-12-24 10:00 started\n", "text/plain"],
    ["feed.xml", "<feed><entry/></feed>", "text/xml"],
    ["DUMP.SQL", "SELECT 1;\n", "application/x-sql"],
  ])("names %s", async (name, content, expected) => {
    expect((await getFileMetaDataForUpload(new File([content], name))).type).toBe(expected);
  });

  it.each(["app.log", "feed.xml", "dump.sql"])("does not trust the extension of a binary %s", async (name) => {
    const file = new File([new Uint8Array([0x41, 0x00, 0x01, 0x42])], name);
    expect((await getFileMetaDataForUpload(file)).type).toBe("");
  });
});
