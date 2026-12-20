/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import {
  MAX_FILES_PER_DROP,
  classifyDragItems,
  formatMegabytes,
  hasFiles,
  isDescriptionImage,
  planBatch,
  skipNotices,
  splitByDescriptionType,
} from "./files";

const MB = 1024 * 1024;
const file = (name: string, size = 1, type = "text/plain") => ({ name, size, type });
const files = (count: number, size = 1) => Array.from({ length: count }, (_, i) => file(`f${i + 1}`, size));
const names = (list: { name: string }[]) => list.map((f) => f.name);

describe("hasFiles", () => {
  it("is true only when the drag lists Files", () => {
    expect(hasFiles(["text/plain", "Files"])).toBe(true);
    expect(hasFiles(["text/plain", "text/uri-list"])).toBe(false);
    expect(hasFiles([])).toBe(false);
    expect(hasFiles(null)).toBe(false);
    expect(hasFiles(undefined)).toBe(false);
  });
});

describe("isDescriptionImage", () => {
  it("accepts what the editor inserts and nothing else", () => {
    for (const type of ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "IMAGE/PNG"]) {
      expect(isDescriptionImage(type)).toBe(true);
    }
    for (const type of ["image/svg+xml", "image/bmp", "application/pdf", "text/plain", ""]) {
      expect(isDescriptionImage(type)).toBe(false);
    }
  });
});

const item = (type: string, kind = "file") => ({ kind, type });

describe("classifyDragItems", () => {
  it("sorts a drag by the types of its files", () => {
    expect(classifyDragItems([item("image/png"), item("image/webp")])).toBe("images");
    expect(classifyDragItems([item("application/pdf")])).toBe("other");
    expect(classifyDragItems([item("application/pdf"), item("text/csv")])).toBe("other");
    expect(classifyDragItems([item("image/png"), item("application/zip")])).toBe("mixed");
  });

  it("does not warn about a file whose type the browser does not know", () => {
    expect(classifyDragItems([item("")])).toBe("unknown");
    expect(classifyDragItems([item(""), item("image/png")])).toBe("images");
    expect(classifyDragItems([item(""), item("application/pdf")])).toBe("mixed");
  });

  it("ignores items that are not files, and drags without items", () => {
    expect(classifyDragItems([item("text/plain", "string")])).toBe("unknown");
    expect(classifyDragItems([item("text/plain", "string"), item("image/gif")])).toBe("images");
    expect(classifyDragItems([])).toBe("unknown");
    expect(classifyDragItems(undefined)).toBe("unknown");
  });
});

describe("splitByDescriptionType", () => {
  it("keeps the drop order in both lists", () => {
    const dropped = [
      file("a.png", 1, "image/png"),
      file("b.pdf", 1, "application/pdf"),
      file("c.gif", 1, "image/gif"),
      file("d", 1, ""),
    ];
    const { images, others } = splitByDescriptionType(dropped);
    expect(names(images)).toEqual(["a.png", "c.gif"]);
    expect(names(others)).toEqual(["b.pdf", "d"]);
  });
});

describe("planBatch", () => {
  it("uploads everything of a small drop in order", () => {
    const plan = planBatch(files(3), 5 * MB);
    expect(names(plan.upload)).toEqual(["f1", "f2", "f3"]);
    expect(plan.tooLarge).toEqual([]);
    expect(plan.overflow).toEqual([]);
  });

  it("uploads the first ten and reports the rest", () => {
    const plan = planBatch(files(13), 5 * MB);
    expect(MAX_FILES_PER_DROP).toBe(10);
    expect(plan.upload).toHaveLength(10);
    expect(names(plan.upload)[9]).toBe("f10");
    expect(names(plan.overflow)).toEqual(["f11", "f12", "f13"]);
  });

  it("skips files over the size limit and still uploads the rest", () => {
    const dropped = [file("a", 1 * MB), file("big", 6 * MB), file("b", 5 * MB), file("huge", 50 * MB)];
    const plan = planBatch(dropped, 5 * MB);
    expect(names(plan.upload)).toEqual(["a", "b"]);
    expect(names(plan.tooLarge)).toEqual(["big", "huge"]);
  });

  it("does not spend one of the ten slots on a file that is too large", () => {
    const dropped = [...files(9), file("big", 9 * MB), file("f10"), file("f11")];
    const plan = planBatch(dropped, 5 * MB);
    expect(names(plan.upload)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10"]);
    expect(names(plan.tooLarge)).toEqual(["big"]);
    expect(names(plan.overflow)).toEqual(["f11"]);
  });

  it("takes any size when the instance reports no usable limit", () => {
    expect(planBatch([file("a", 900 * MB)], 0).upload).toHaveLength(1);
    expect(planBatch([file("a", 900 * MB)], Number.NaN).upload).toHaveLength(1);
  });

  it("handles an empty drop and a custom file cap", () => {
    expect(planBatch([], 5 * MB)).toEqual({ upload: [], tooLarge: [], overflow: [] });
    expect(names(planBatch(files(3), 5 * MB, 2).overflow)).toEqual(["f3"]);
  });
});

describe("formatMegabytes", () => {
  it("shows whole megabytes plainly and others with one decimal", () => {
    expect(formatMegabytes(5 * MB)).toBe(5);
    expect(formatMegabytes(1.5 * MB)).toBe(1.5);
    expect(formatMegabytes(5_000_000)).toBe(4.8);
  });
});

describe("skipNotices", () => {
  it("has nothing to say when nothing was skipped", () => {
    expect(skipNotices(planBatch(files(3), 5 * MB), 5 * MB)).toEqual([]);
  });

  it("summarises the files over the size limit in one notice", () => {
    const plan = planBatch([file("a"), file("b", 6 * MB), file("c", 7 * MB)], 5 * MB);
    expect(skipNotices(plan, 5 * MB)).toEqual([{ key: "skipped_too_large", values: { count: 2, size: 5 } }]);
  });

  it("adds a notice for the files beyond ten", () => {
    const plan = planBatch([...files(12), file("big", 9 * MB)], 5 * MB);
    expect(skipNotices(plan, 5 * MB)).toEqual([
      { key: "skipped_too_large", values: { count: 1, size: 5 } },
      { key: "skipped_over_limit", values: { count: 2, max: 10 } },
    ]);
  });
});
