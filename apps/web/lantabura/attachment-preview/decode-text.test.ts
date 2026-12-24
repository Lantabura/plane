/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { decodeText } from "./decode-text";

const TEXT = "Nama\tKafé 😀\r\n";
const utf16 = (littleEndian: boolean) => {
  const view = new DataView(new ArrayBuffer(2 + TEXT.length * 2));
  view.setUint16(0, 0xfeff, littleEndian);
  for (let i = 0; i < TEXT.length; i++) view.setUint16(2 + i * 2, TEXT.charCodeAt(i), littleEndian);
  return view.buffer;
};

describe("decodeText", () => {
  it.each([
    ["UTF-16 little endian", utf16(true)],
    ["UTF-16 big endian", utf16(false)],
    ["UTF-8", new TextEncoder().encode(TEXT).buffer],
    ["UTF-8 with a byte order mark", new TextEncoder().encode(`\ufeff${TEXT}`).buffer],
  ])("reads %s without the byte order mark", (_name, buffer) => {
    expect(decodeText(buffer)).toBe(TEXT);
  });

  it("reads files shorter than a byte order mark", () => {
    expect(decodeText(new ArrayBuffer(0))).toBe("");
    expect(decodeText(new TextEncoder().encode("a").buffer)).toBe("a");
  });
});
