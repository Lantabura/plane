/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** How the preview shows a file. `unsupported` gets the "not available" panel with a Download button. */
export type TPreviewKind = "image" | "pdf" | "video" | "audio" | "text" | "unsupported";

const IMAGE_MIME: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/x-ms-bmp": "bmp",
  "image/svg+xml": "svg",
};

// extension -> MIME type; the kind follows from the type. The MIME type of an upload is whatever the browser of
// the uploader guessed (empty or `application/octet-stream` for many files), so the extension is the fallback.
const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  weba: "audio/webm",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
};

const TEXT_MIME = new Set(["text/plain", "text/markdown", "text/x-markdown", "text/csv", "application/csv"]);

const normalizeMime = (mimeType?: string | null): string => (mimeType ?? "").split(";")[0].trim().toLowerCase();

const kindOfMime = (mime: string): TPreviewKind => {
  if (!mime) return "unsupported";
  if (mime in IMAGE_MIME) return "image";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (TEXT_MIME.has(mime)) return "text";
  return "unsupported";
};

// same rule as `getFileExtension` of @plane/utils, which a unit test cannot import (the package is built first)
const extensionOf = (name: string): string => {
  const text = name ?? "";
  return text.slice(((text.lastIndexOf(".") - 1) >>> 0) + 2).toLowerCase();
};

/** The kind from the MIME type, then from the extension; anything else is `unsupported`. */
export const getPreviewKind = (name: string, mimeType?: string | null): TPreviewKind => {
  const byMime = kindOfMime(normalizeMime(mimeType));
  if (byMime !== "unsupported") return byMime;
  const byExtension = EXTENSION_MIME[extensionOf(name)];
  return byExtension ? kindOfMime(byExtension) : "unsupported";
};

/** The MIME type to give a Blob: the stored one when it names a previewable kind, else the one of the extension. */
export const getPreviewMime = (name: string, mimeType?: string | null): string => {
  const mime = normalizeMime(mimeType);
  if (kindOfMime(mime) !== "unsupported") return mime === "image/jpg" ? "image/jpeg" : mime;
  return EXTENSION_MIME[extensionOf(name)] ?? "application/octet-stream";
};

/**
 * An `<img>` may point at the attachment URL itself (a `Content-Disposition: attachment` header does not apply to
 * images). An SVG is the exception: browsers draw one in an `<img>` only when it is served as `image/svg+xml`, so
 * it is read into a Blob of that type first.
 */
export const imageNeedsBlob = (name: string, mimeType?: string | null): boolean =>
  getPreviewMime(name, mimeType) === "image/svg+xml";

/** The index `delta` steps from `index` in a list of `length`, wrapping at both ends. -1 for an empty list. */
export const wrapIndex = (index: number, delta: number, length: number): number => {
  if (length <= 0) return -1;
  return (((index + delta) % length) + length) % length;
};

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
export const ZOOM_STEP = 1.25;

/** One zoom step in or out from `scale`, kept within the limits. */
export const stepZoom = (scale: number, direction: 1 | -1): number => {
  const next = direction === 1 ? scale * ZOOM_STEP : scale / ZOOM_STEP;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
};

/** The work item whose attachment id list (the store's `attachments`) holds `attachmentId`. */
export const findIssueIdOfAttachment = (
  lists: Record<string, string[] | undefined>,
  attachmentId: string
): string | undefined => Object.keys(lists).find((issueId) => lists[issueId]?.includes(attachmentId));
