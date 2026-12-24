/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { getFileMetaDataForUpload } from "../helper";

const utf16 = (text: string, littleEndian = true) => {
  const view = new DataView(new ArrayBuffer(2 + text.length * 2));
  view.setUint16(0, 0xfeff, littleEndian);
  for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), littleEndian);
  return view.buffer;
};

// The text types the fork adds to upstream's list in helper.ts.
describe("text types of the fork", () => {
  it.each([
    ["app.log", "2026-12-24 10:00 started\n", "text/plain"],
    ["feed.xml", "<feed><entry/></feed>", "text/xml"],
    ["DUMP.SQL", "SELECT 1;\n", "application/x-sql"],
  ])("names %s", async (name, content, expected) => {
    expect((await getFileMetaDataForUpload(new File([content], name))).type).toBe(expected);
  });

  it.each([
    ["script.sql", utf16("SELECT 1;\r\nGO\r\n"), "application/x-sql"],
    ["Unicode Text.txt", utf16("Nama\tJumlah\r\nKafé 😀\t2\r\n"), "text/plain"],
    ["export.csv", utf16("id,name\n1,Plane\n", false), "text/csv"],
    // longer than the 4096 bytes that are read, with a pair of code units across the cut
    ["long.log", utf16("a".repeat(2046) + "😀".repeat(50)), "text/plain"],
  ])("takes UTF-16 with a byte order mark: %s", async (name, content, expected) => {
    expect((await getFileMetaDataForUpload(new File([content], name))).type).toBe(expected);
  });

  it.each([
    ["control.txt", utf16("A\u0001B", false)],
    ["zeros.sql", utf16("A\u0000B", false)],
    ["lone-surrogate.csv", utf16("A\ud800B", false)],
  ])("does not take a byte order mark for text: %s", async (name, content) => {
    expect((await getFileMetaDataForUpload(new File([content], name))).type).toBe("");
  });

  it.each(["song.mp3", "song.txt"])("keeps an MP3 an MP3: %s", async (name) => {
    const frame = new Uint8Array(64).fill(0x55);
    frame.set([0xff, 0xfb, 0x90, 0x00]);
    expect((await getFileMetaDataForUpload(new File([frame], name))).type).toBe("audio/mpeg");
  });

  it.each(["app.log", "feed.xml", "dump.sql"])("does not trust the extension of a binary %s", async (name) => {
    const file = new File([new Uint8Array([0x41, 0x00, 0x01, 0x42])], name);
    expect((await getFileMetaDataForUpload(file)).type).toBe("");
  });
});
