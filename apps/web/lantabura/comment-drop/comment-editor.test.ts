/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { hasUploadingImage, imageFiles, insertFileLink, mapPosition, placeFiles, removeImage } from "./comment-editor";
import { code, createTestEditor, img, list, p, pdfFile, pngFile, show } from "./test-editor";

const POINT = { left: 0, top: 0 };
const HREF = "https://plane.test/api/assets/x/";
const link = (name: string) => ({ name, href: HREF });
const positions = (placed: { pos: number }[]) => placed.map(({ pos }) => pos);

describe("placeFiles", () => {
  it("puts the first image in place of the empty line of an empty comment", () => {
    const editor = createTestEditor();
    placeFiles(editor, [pngFile("a"), pngFile("b")], POINT);
    expect(show(editor)).toEqual(["[img-a]", "[img-b]"]);
  });

  it("puts images under the block under the pointer, else at the end", () => {
    const over = createTestEditor([p("one"), p("two")], { pos: 2, inside: 0 });
    placeFiles(over, [pngFile("a"), pngFile("b")], POINT);
    expect(show(over)).toEqual(["one", "[img-a]", "[img-b]", "two"]);

    const beside = createTestEditor([p("one"), p("two")]);
    placeFiles(beside, [pngFile("a")], POINT);
    expect(show(beside)).toEqual(["one", "two", "[img-a]"]);
  });

  it("puts images under an image that comes first, also for its top half", () => {
    const editor = createTestEditor([img("old"), p("text")], { pos: 0, inside: 0 });
    placeFiles(editor, [pngFile("a")], POINT);
    expect(show(editor)).toEqual(["[old]", "[img-a]", "text"]);
  });

  it("returns where the links go between the images", () => {
    const files = [pdfFile("1"), pngFile("a"), pdfFile("2"), pngFile("b"), pdfFile("3")];
    expect(positions(placeFiles(createTestEditor(), files, POINT))).toEqual([0, 1, 2]);
    expect(positions(placeFiles(createTestEditor([p("one")]), files, POINT))).toEqual([5, 6, 7]);
  });

  it("pastes at the cursor: splits a line, and adds no empty line at its ends", () => {
    const paste = (cursor: number) => {
      const editor = createTestEditor([p("abcd")]);
      editor.commands.setTextSelection(cursor);
      placeFiles(editor, [pngFile("a"), pdfFile("1"), pngFile("b")], "cursor");
      return show(editor);
    };
    expect(paste(3)).toEqual(["ab", "[img-a]", "[img-b]", "cd"]);
    expect(paste(1)).toEqual(["[img-a]", "[img-b]", "abcd"]);
    expect(paste(5)).toEqual(["abcd", "[img-a]", "[img-b]"]);
  });
});

describe("insertFileLink", () => {
  it("puts a paperclip and the linked name in place of the empty line", () => {
    const editor = createTestEditor();
    expect(insertFileLink(editor, 1, link("report.pdf"))).toBe(editor.state.doc.content.size);
    expect(show(editor)).toEqual([":📎: <a>report.pdf</a>"]);
    expect(editor.state.doc.firstChild?.lastChild?.marks[0].attrs.href).toBe(HREF);
  });

  it("keeps one link around emoji in the name", () => {
    const editor = createTestEditor();
    insertFileLink(editor, 1, link("party 🎉.zip"));
    expect(show(editor)).toEqual([":📎: <a>party :🎉:.zip</a>"]);
  });

  it("splits a line at the cursor, but never a code block", () => {
    const text = createTestEditor([p("abcd")]);
    insertFileLink(text, 3, link("f"));
    expect(show(text)).toEqual(["ab", ":📎: <a>f</a>", "cd"]);

    const block = createTestEditor([code("abcd"), p("x")]);
    insertFileLink(block, 3, link("f"));
    expect(show(block)).toEqual(["codeBlock(abcd)", ":📎: <a>f</a>", "x"]);
  });

  it("stays inside a list item", () => {
    const editor = createTestEditor([list("ab", "cd")]);
    insertFileLink(editor, 5, link("f"));
    expect(show(editor)).toEqual(["bulletList(listItem(ab|:📎: <a>f</a>)|listItem(cd))"]);
  });

  it("leaves the cursor in the text, and moves it on from the link above", () => {
    const text = createTestEditor([p("abc")]);
    text.commands.setTextSelection(2);
    insertFileLink(text, 5, link("f"));
    expect(text.state.selection.from).toBe(2);

    const empty = createTestEditor();
    const end = insertFileLink(empty, 1, link("f"));
    expect(empty.state.selection.from).toBe(end - 1);
    const next = insertFileLink(empty, end, link("g"));
    expect(empty.state.selection.from).toBe(next - 1);
    expect(show(empty)).toEqual([":📎: <a>f</a>", ":📎: <a>g</a>"]);
  });

  it("accepts a position beyond the end", () => {
    const editor = createTestEditor([p("abc")]);
    insertFileLink(editor, 999, link("f"));
    expect(show(editor)).toEqual(["abc", ":📎: <a>f</a>"]);
  });
});

describe("removeImage", () => {
  it("takes the image out and leaves an empty line when it was alone", () => {
    const editor = createTestEditor([p("a"), img("x"), p("b")]);
    imageFiles(editor)?.set("x", { event: "drop" });
    expect(removeImage(editor, "x")).toBe(true);
    expect(show(editor)).toEqual(["a", "b"]);
    expect(imageFiles(editor)?.has("x")).toBe(false);
    expect(removeImage(editor, "x")).toBe(false);

    const alone = createTestEditor([img("x")]);
    removeImage(alone, "x");
    expect(show(alone)).toEqual([""]);
  });
});

describe("hasUploadingImage", () => {
  const blocks = (image: object, running: [string, number][] = [], files: [string, { event: string }][] = []) =>
    hasUploadingImage(createTestEditor([p("a"), image]).state.doc, new Map(running), new Map(files));

  it("blocks for an upload in flight and for a dropped file about to upload", () => {
    expect(blocks(img("x", "uploading"), [["x", 1]])).toBe(true);
    expect(blocks(img("x"), [], [["x", { event: "drop" }]])).toBe(true);
  });

  it("does not block for a broken image, an unused placeholder or a deleted image", () => {
    expect(blocks(img("x", "uploading"))).toBe(false);
    expect(blocks(img("x"))).toBe(false);
    expect(blocks(img("x"), [], [["x", { event: "insert" }]])).toBe(false);
    expect(blocks(img("x"), [["deleted", 1]], [["deleted", { event: "drop" }]])).toBe(false);
  });
});

describe("mapPosition", () => {
  const follow = (content: object[], pos: number, edit: (editor: ReturnType<typeof createTestEditor>) => void) => {
    const editor = createTestEditor(content);
    let mapped = pos;
    editor.on("transaction", (event) => {
      mapped = mapPosition(mapped, event);
    });
    edit(editor);
    return mapped;
  };

  it("follows text typed above and at the cursor", () => {
    expect(follow([p("one"), p("two")], 5, (e) => e.view.dispatch(e.state.tr.insertText("xx", 1)))).toBe(7);
    expect(follow([p("one")], 4, (e) => e.view.dispatch(e.state.tr.insertText("xx", 4)))).toBe(6);
  });

  it("stays right below its block when a line is added there", () => {
    const mapped = follow([p("one")], 5, (e) =>
      e.view.dispatch(e.state.tr.insert(5, e.schema.nodes.paragraph.create()))
    );
    expect(mapped).toBe(5);
  });

  it("counts the emoji the editor replaces after the edit", () => {
    expect(follow([p("one"), p("two")], 5, (e) => e.view.dispatch(e.state.tr.insertText("🎉", 1)))).toBe(6);
  });
});
