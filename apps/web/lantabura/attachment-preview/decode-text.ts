/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** The text of a file: UTF-16 when it starts with that byte order mark (exports of SQL Server and Excel), else UTF-8. */
export const decodeText = (buffer: ArrayBuffer): string => {
  const [first, second] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(buffer);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(buffer);
  return new TextDecoder().decode(buffer);
};
