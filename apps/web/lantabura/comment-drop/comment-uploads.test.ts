/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TCommentEditor } from "./comment-editor";
import type { TCommentUploadState } from "./comment-uploads";
import { CommentUploads } from "./comment-uploads";
import { createTestEditor, img, p, pdfFile, pngFile, show } from "./test-editor";

const POINT = { left: 0, top: 0 };
const HREF = "https://plane.test/api/assets/x/";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.runAllTimersAsync();

/** Uploads that end when the test says so. */
function deferred() {
  const pending: { name: string; resolve: (href: string) => void; reject: (error: Error) => void }[] = [];
  const upload = vi.fn(
    (file: File) => new Promise<string>((resolve, reject) => pending.push({ name: file.name, resolve, reject }))
  );
  return { pending, upload };
}

function setup(content?: object[]) {
  const editor = createTestEditor(content);
  const host = { editor: editor as TCommentEditor | null };
  const states: TCommentUploadState[] = [];
  const onFailed = vi.fn();
  const onUploaded = vi.fn();
  const uploads = new CommentUploads({
    findEditor: () => host.editor,
    onChange: (state) => states.push(state),
    onFailed,
  });
  const last = () => states[states.length - 1];
  return { editor, host, uploads, states, last, onFailed, onUploaded, ...deferred() };
}

describe("files", () => {
  it("uploads one after another and links each in drop order between the images", async () => {
    const s = setup([p("text")]);
    s.uploads.add([pdfFile("1"), pngFile("a"), pdfFile("2"), pdfFile("3")], POINT, s.upload, s.onUploaded);
    expect(show(s.editor)).toEqual(["text", "[img-a]"]);
    expect(s.last().uploading.map(({ name }) => name)).toEqual(["1", "2", "3"]);
    await settle();
    expect(s.upload).toHaveBeenCalledTimes(1);

    s.pending[0].resolve(HREF);
    await settle();
    s.pending[1].resolve(HREF);
    await settle();
    s.pending[2].resolve(HREF);
    await settle();
    expect(show(s.editor)).toEqual(["text", "<a>:📎: 1</a>", "[img-a]", "<a>:📎: 2</a>", "<a>:📎: 3</a>"]);
    expect(s.last().uploading).toEqual([]);
    expect(s.onUploaded).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an empty comment", [p()], 1, ["<a>:📎: 1</a>", "<a>:📎: 2</a>"]],
    ["the end of a line", [p("ab")], 3, ["ab", "<a>:📎: 1</a>", "<a>:📎: 2</a>"]],
    ["the start of a line", [p("ab")], 1, ["<a>:📎: 1</a>", "<a>:📎: 2</a>", "ab"]],
    ["the middle of a line", [p("ab")], 2, ["a", "<a>:📎: 1</a>", "<a>:📎: 2</a>", "b"]],
  ])("keeps the order of files pasted at %s", async (_name, content, cursor, expected) => {
    const s = setup(content);
    s.editor.commands.setTextSelection(cursor);
    s.uploads.add([pdfFile("1"), pdfFile("2")], "cursor", async () => HREF, s.onUploaded);
    await settle();
    expect(show(s.editor)).toEqual(expected);
  });

  it("links below the image when the editor adds a line under it", async () => {
    const s = setup();
    s.uploads.add([pngFile("a"), pdfFile("1")], POINT, s.upload, s.onUploaded);
    await settle();
    s.editor.view.dispatch(s.editor.state.tr.insert(1, s.editor.schema.nodes.paragraph.create()));
    s.pending[0].resolve(HREF);
    await settle();
    expect(show(s.editor)).toEqual(["[img-a]", "<a>:📎: 1</a>", ""]);
  });

  it("links under the text typed into the empty comment meanwhile", async () => {
    const s = setup();
    s.uploads.add([pdfFile("1")], POINT, s.upload, s.onUploaded);
    await settle();
    s.editor.view.dispatch(s.editor.state.tr.insertText("see", 1));
    s.pending[0].resolve(HREF);
    await settle();
    expect(show(s.editor)).toEqual(["see", "<a>:📎: 1</a>"]);
  });

  it("blocks until the last one ended and reports the failed ones once", async () => {
    const s = setup([p("text")]);
    s.uploads.add([pdfFile("1"), pdfFile("2"), pdfFile("3")], POINT, s.upload, s.onUploaded);
    await settle();
    s.pending[0].reject(new Error("refused"));
    await settle();
    s.pending[1].reject(new Error("refused"));
    await settle();
    expect(s.uploads.isBlocked()).toBe(true);
    expect(s.onFailed).not.toHaveBeenCalled();
    s.pending[2].resolve(HREF);
    await settle();
    expect(s.uploads.isBlocked()).toBe(false);
    expect(s.last().blocked).toBe(false);
    expect(s.onFailed.mock.calls).toEqual([[2]]);
    expect(show(s.editor)).toEqual(["text", "<a>:📎: 3</a>"]);
  });

  it("finishes the uploads of a closed comment box without a link", async () => {
    const s = setup([p("text")]);
    s.uploads.add([pdfFile("1"), pdfFile("2")], POINT, s.upload, s.onUploaded);
    await settle();
    s.editor.destroy();
    s.host.editor = null;
    s.uploads.detach();
    s.pending[0].resolve(HREF);
    await settle();
    s.pending[1].resolve(HREF);
    await settle();
    expect(s.onUploaded).toHaveBeenCalledTimes(1);
    expect(s.onFailed).not.toHaveBeenCalled();
    expect(s.uploads.isBlocked()).toBe(false);
  });

  it("does not link files of another work item", async () => {
    const s = setup([p("text")]);
    s.uploads.add([pdfFile("1")], POINT, s.upload, s.onUploaded);
    await settle();
    s.uploads.detach();
    expect(s.uploads.isBlocked()).toBe(false);
    s.pending[0].resolve(HREF);
    await settle();
    expect(show(s.editor)).toEqual(["text"]);
  });
});

describe("images", () => {
  it("blocks from the drop until the last image ended, then renders again", async () => {
    const s = setup();
    s.uploads.add([pngFile("a"), pngFile("b")], POINT, s.upload, s.onUploaded);
    expect(s.last().blocked).toBe(true);
    const a = s.uploads.trackImage("img-a", () => s.upload(pngFile("a")));
    const b = s.uploads.trackImage("img-b", () => s.upload(pngFile("b")));
    // the editor forgets the files once the images are uploaded
    (
      s.editor.storage as unknown as { imageComponent: { fileMap: Map<string, unknown> } }
    ).imageComponent.fileMap.clear();
    s.pending[0].resolve("asset-a");
    await a;
    await settle();
    expect(s.uploads.isBlocked()).toBe(true);

    s.pending[1].resolve("asset-b");
    await b;
    expect(s.uploads.isBlocked()).toBe(true);
    const renders = s.states.length;
    await settle();
    expect(s.uploads.isBlocked()).toBe(false);
    expect(s.states.length).toBeGreaterThan(renders);
    expect(s.last().blocked).toBe(false);
  });

  it("takes failed images out, passes the error on and reports them once", async () => {
    const s = setup([p("text"), img("x"), img("y")]);
    const x = s.uploads.trackImage("x", () => s.upload(pngFile("x")));
    const y = s.uploads.trackImage("y", () => s.upload(pngFile("y")));
    s.pending[0].reject(new Error("refused"));
    await expect(x).rejects.toThrow("refused");
    await settle();
    expect(s.onFailed).not.toHaveBeenCalled();
    s.pending[1].reject(new Error("refused"));
    await expect(y).rejects.toThrow("refused");
    await settle();
    expect(show(s.editor)).toEqual(["text"]);
    expect(s.onFailed.mock.calls).toEqual([[2]]);
    expect(s.last().blocked).toBe(false);
  });

  it("unblocks when the uploading image is deleted, although the editor still reports an upload", async () => {
    const s = setup([p("text"), img("x")]);
    void s.uploads.trackImage("x", () => s.upload(pngFile("x")));
    s.editor.storage.utility.uploadInProgress = true;
    expect(s.last().blocked).toBe(true);
    s.editor.view.dispatch(s.editor.state.tr.delete(6, 7));
    await settle();
    expect(s.last().blocked).toBe(false);
    expect(s.editor.storage.utility.uploadInProgress).toBe(false);
  });

  it("never blocks for an old broken image", () => {
    const s = setup([p("text"), img("old", "uploading")]);
    s.uploads.attach();
    s.editor.view.dispatch(s.editor.state.tr.insertText("more", 1));
    expect(s.uploads.isBlocked()).toBe(false);
    expect(s.states).toEqual([]);
  });
});
