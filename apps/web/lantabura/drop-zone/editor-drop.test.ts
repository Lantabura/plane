/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { blockInsertPos, insertDroppedImages } from "./editor-drop";
import type { TDropEditor } from "./editor-drop";

type TInsert = (props: { file: File; pos: number; event: "drop" }) => boolean;

// A document of two paragraphs: positions 0-12 are the first (size 12), 12-24 the second; size 24.
const BLOCKS = [
  { from: 0, to: 12 },
  { from: 12, to: 24 },
];

const fakeEditor = (hit: number | null, insert = vi.fn<TInsert>(() => true), isEditable = true): TDropEditor => {
  let size = 24;
  return {
    isEditable,
    state: {
      doc: {
        get content() {
          return { size };
        },
        resolve: (pos) => {
          const block = BLOCKS.find((b) => pos > b.from && pos < b.to);
          return { depth: block ? 1 : 0, after: () => block?.to ?? pos };
        },
      },
    },
    view: { posAtCoords: () => (hit === null ? null : { pos: hit }) },
    // like tiptap, each read of `commands` is bound to the state of that moment: a second command through the
    // same object would dispatch a stale transaction, so the fake refuses it
    get commands() {
      let used = false;
      return {
        insertImageComponent: (props: Parameters<TInsert>[0]) => {
          if (used) throw new Error("stale commands object");
          used = true;
          size += 1;
          return insert(props);
        },
      };
    },
  };
};

const file = (name: string) => new File(["x"], name, { type: "image/png" });
const point = { left: 10, top: 10 };

describe("blockInsertPos", () => {
  it("is after the block under the pointer, so the line is not split", () => {
    expect(blockInsertPos(fakeEditor(5), point)).toBe(12);
    expect(blockInsertPos(fakeEditor(20), point)).toBe(24);
  });

  it("keeps a position already between two blocks", () => {
    expect(blockInsertPos(fakeEditor(12), point)).toBe(12);
  });

  it("is the end of the description when the pointer is not over the text", () => {
    expect(blockInsertPos(fakeEditor(null), point)).toBe(24);
  });
});

describe("insertDroppedImages", () => {
  it("inserts the images one under the other after the line", () => {
    const insert = vi.fn<TInsert>(() => true);
    const count = insertDroppedImages(fakeEditor(5, insert), [file("a.png"), file("b.png")], point);
    expect(count).toBe(2);
    expect(insert.mock.calls.map(([props]) => props.pos)).toEqual([12, 13]);
    expect(insert.mock.calls.every(([props]) => props.event === "drop")).toBe(true);
  });

  it("counts only the images the editor took (too large, wrong type)", () => {
    const insert = vi.fn<TInsert>().mockReturnValueOnce(false).mockReturnValue(true);
    expect(insertDroppedImages(fakeEditor(5, insert), [file("big.png"), file("ok.png")], point)).toBe(1);
  });

  it("inserts nothing in a read-only editor", () => {
    const insert = vi.fn<TInsert>(() => true);
    expect(insertDroppedImages(fakeEditor(5, insert, false), [file("a.png")], point)).toBe(0);
    expect(insert).not.toHaveBeenCalled();
  });
});
