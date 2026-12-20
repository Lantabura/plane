/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Lantabura fork (UI/UX feedback, lb.6). Upstream detects the type of an upload from the file's first bytes only.
// Text files have no such signature, so their type came out empty and the API refused them ("Invalid file type"):
// a TXT or CSV could not be attached at all. For a file without a signature, this names its type from a short list
// of text types, by the browser's type or else by the extension. The API still checks every type against its own
// allowlist (ATTACHMENT_MIME_TYPES), so nothing is accepted that the server would not accept.

/** Text types this fallback may name; all of them are in the API's ATTACHMENT_MIME_TYPES. */
const TEXT_TYPES_BY_EXTENSION: Record<string, string> = {
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  markdown: "text/markdown",
  json: "application/json",
  xml: "text/xml",
  sql: "application/x-sql",
};

const TEXT_TYPES = new Set(Object.values(TEXT_TYPES_BY_EXTENSION).concat(["application/xml"]));

/**
 * The type of a file whose first bytes match no known signature: the browser's type when it is one of the text
 * types above, else the type of its extension, else "" (unknown, as upstream).
 */
export const getTextFallbackType = (file: Pick<File, "name" | "type">): string => {
  const declared = (file.type ?? "").split(";")[0].trim().toLowerCase();
  if (TEXT_TYPES.has(declared)) return declared;
  const dot = file.name.lastIndexOf(".");
  if (dot < 0) return "";
  return TEXT_TYPES_BY_EXTENSION[file.name.slice(dot + 1).toLowerCase()] ?? "";
};
