/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import {
  findIssueIdOfAttachment,
  getPreviewKind,
  getPreviewMime,
  imageNeedsBlob,
  stepZoom,
  wrapIndex,
  ZOOM_MAX,
  ZOOM_MIN,
} from "./kind";

describe("getPreviewKind", () => {
  it("takes the kind from the MIME type", () => {
    expect(getPreviewKind("a", "image/png")).toBe("image");
    expect(getPreviewKind("a", "image/jpeg")).toBe("image");
    expect(getPreviewKind("a", "image/gif")).toBe("image");
    expect(getPreviewKind("a", "image/webp")).toBe("image");
    expect(getPreviewKind("a", "image/bmp")).toBe("image");
    expect(getPreviewKind("a", "image/svg+xml")).toBe("image");
    expect(getPreviewKind("a", "application/pdf")).toBe("pdf");
    expect(getPreviewKind("a", "video/mp4")).toBe("video");
    expect(getPreviewKind("a", "audio/mpeg")).toBe("audio");
    expect(getPreviewKind("a", "text/plain")).toBe("text");
    expect(getPreviewKind("a", "text/markdown")).toBe("text");
    expect(getPreviewKind("a", "text/csv")).toBe("text");
  });

  it("ignores case and parameters of the MIME type", () => {
    expect(getPreviewKind("a", "Text/Plain; charset=utf-8")).toBe("text");
    expect(getPreviewKind("a", " IMAGE/PNG ")).toBe("image");
  });

  it("falls back to the extension when the MIME type is empty or generic", () => {
    expect(getPreviewKind("photo.jpg", "")).toBe("image");
    expect(getPreviewKind("photo.jpeg", undefined)).toBe("image");
    expect(getPreviewKind("photo.bmp", "application/octet-stream")).toBe("image");
    expect(getPreviewKind("logo.svg", null)).toBe("image");
    expect(getPreviewKind("notes.md", "")).toBe("text");
    expect(getPreviewKind("data.csv", "application/octet-stream")).toBe("text");
    expect(getPreviewKind("manual.pdf", "")).toBe("pdf");
    expect(getPreviewKind("clip.webm", "")).toBe("video");
    expect(getPreviewKind("song.flac", "")).toBe("audio");
  });

  it("reads an upper-case extension", () => {
    expect(getPreviewKind("SCREENSHOT.PNG", "")).toBe("image");
    expect(getPreviewKind("README.TXT", "application/octet-stream")).toBe("text");
    expect(getPreviewKind("Report.PDF", "")).toBe("pdf");
  });

  it("uses the last extension of a name with several dots", () => {
    expect(getPreviewKind("archive.tar.gz", "")).toBe("unsupported");
    expect(getPreviewKind("v1.2.final.png", "")).toBe("image");
  });

  it("does not preview an unknown or unsupported file", () => {
    expect(getPreviewKind("bundle.zip", "application/zip")).toBe("unsupported");
    expect(getPreviewKind("bundle.zip", "")).toBe("unsupported");
    expect(getPreviewKind("sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(
      "unsupported"
    );
    expect(getPreviewKind("page.html", "text/html")).toBe("unsupported");
    expect(getPreviewKind("Makefile", "")).toBe("unsupported");
    expect(getPreviewKind("", "")).toBe("unsupported");
    expect(getPreviewKind(".gitignore", "")).toBe("unsupported");
  });

  it("lets the extension decide when the MIME type names an unsupported kind", () => {
    expect(getPreviewKind("photo.png", "application/zip")).toBe("image");
  });
});

describe("getPreviewMime", () => {
  it("keeps a previewable MIME type", () => {
    expect(getPreviewMime("a.pdf", "application/pdf")).toBe("application/pdf");
    expect(getPreviewMime("a.png", "image/png; foo=bar")).toBe("image/png");
    expect(getPreviewMime("a.jpg", "image/jpg")).toBe("image/jpeg");
  });

  it("takes the type of the extension for a missing or generic one", () => {
    expect(getPreviewMime("a.PDF", "")).toBe("application/pdf");
    expect(getPreviewMime("a.svg", "application/octet-stream")).toBe("image/svg+xml");
    expect(getPreviewMime("a.mp3", undefined)).toBe("audio/mpeg");
    expect(getPreviewMime("a.zip", "")).toBe("application/octet-stream");
  });
});

describe("imageNeedsBlob", () => {
  it("is true for an SVG only", () => {
    expect(imageNeedsBlob("a.svg", "")).toBe(true);
    expect(imageNeedsBlob("a", "image/svg+xml")).toBe(true);
    expect(imageNeedsBlob("a.png", "image/png")).toBe(false);
    expect(imageNeedsBlob("a.bmp", "")).toBe(false);
  });
});

describe("wrapIndex", () => {
  it("moves within the list", () => {
    expect(wrapIndex(1, 1, 3)).toBe(2);
    expect(wrapIndex(1, -1, 3)).toBe(0);
  });

  it("wraps at both ends", () => {
    expect(wrapIndex(2, 1, 3)).toBe(0);
    expect(wrapIndex(0, -1, 3)).toBe(2);
  });

  it("stays on a single item", () => {
    expect(wrapIndex(0, 1, 1)).toBe(0);
    expect(wrapIndex(0, -1, 1)).toBe(0);
  });

  it("returns -1 for an empty list", () => {
    expect(wrapIndex(0, 1, 0)).toBe(-1);
  });
});

describe("stepZoom", () => {
  it("steps in and out", () => {
    expect(stepZoom(1, 1)).toBeGreaterThan(1);
    expect(stepZoom(1, -1)).toBeLessThan(1);
    expect(stepZoom(stepZoom(1, 1), -1)).toBeCloseTo(1);
  });

  it("stays within the limits", () => {
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
  });
});

describe("findIssueIdOfAttachment", () => {
  const lists = { "issue-a": ["att-1", "att-2"], "issue-b": ["att-3"], "issue-c": undefined };
  it("finds the work item that lists the attachment", () => {
    expect(findIssueIdOfAttachment(lists, "att-2")).toBe("issue-a");
    expect(findIssueIdOfAttachment(lists, "att-3")).toBe("issue-b");
  });
  it("is undefined for an attachment no list holds", () => {
    expect(findIssueIdOfAttachment(lists, "att-9")).toBeUndefined();
    expect(findIssueIdOfAttachment({}, "att-1")).toBeUndefined();
  });
});
