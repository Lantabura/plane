/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Lantabura fork (lb.9). Upstream takes a file for text when its first bytes hold no control bytes. Every second byte of
// Latin text in UTF-16 is zero, so exports of SQL Server Management Studio and Excel ("Unicode Text") were refused.
// Both write a byte order mark (which file-type also takes for an MP3, see helper.ts); with one, the characters are checked instead of the bytes, by the same rule.

const isTextCharacter = (code: number) =>
  (code >= 0x20 && code !== 0x7f && code !== 0xfffd) ||
  code === 0x09 ||
  code === 0x0a ||
  code === 0x0c ||
  code === 0x0d;

/** Whether `bytes`, the start of a file, is text in UTF-16 with a byte order mark. */
export const isUtf16Text = (bytes: Uint8Array): boolean => {
  const littleEndian = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (!littleEndian && !(bytes[0] === 0xfe && bytes[1] === 0xff)) return false;
  // `stream` leaves out a character that the slice cuts in half
  const text = new TextDecoder(littleEndian ? "utf-16le" : "utf-16be").decode(bytes, { stream: true });
  return Array.from(text).every((character) => isTextCharacter(character.codePointAt(0) ?? 0));
};
