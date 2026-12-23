/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Edits of the comment document for dropped and pasted files: where they go, the link to an attachment, taking out
// an image that failed, and which images are still uploading.

import type { CommandProps } from "@plane/editor";
// local imports
import type { TDropEditor } from "../drop-zone/editor-drop";
import { blockInsertPos, insertImagesAt, isBlankDoc } from "../drop-zone/editor-drop";
import { isDescriptionImage } from "../drop-zone/files";

export type TCommentEditor = CommandProps["editor"];
type TDoc = TCommentEditor["state"]["doc"];
type TTransaction = TCommentEditor["state"]["tr"];
type TNodeType = TDoc["type"];

/** Mirrors of `CORE_EXTENSIONS.CUSTOM_IMAGE` and `ECustomImageStatus.PENDING` in packages/editor. */
const IMAGE_NODE = "imageComponent";
const IMAGE_PENDING = "pending";

/** Where a batch goes: the pointer of a drop, or the cursor for a paste. */
export type TInsertPoint = { left: number; top: number } | "cursor";

/** The files the editor still has to upload, or has failed to, per image node id. */
export const imageFiles = (editor: TCommentEditor): Map<string, { event: string }> | undefined =>
  (editor.storage as { imageComponent?: { fileMap: Map<string, { event: string }> } }).imageComponent?.fileMap;

const asDropEditor = (editor: TCommentEditor) => editor as unknown as TDropEditor;

const at = (position: number) => ({ from: position, to: position });

/**
 * Room for a block of `type` on a line of its own at `pos`: next to the line when `pos` is at one of its ends, in
 * place of an empty line, and between the halves of a line split at `pos` otherwise (the split is added to `tr`).
 */
function openLine(tr: TTransaction, pos: number, type: TNodeType): { from: number; to: number } {
  const { doc } = tr;
  if (isBlankDoc(doc as unknown as TDropEditor["state"]["doc"])) return { from: 0, to: doc.content.size };
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const { depth, parent } = $pos;

  if (!parent.isTextblock) {
    if (parent.canReplaceWith($pos.index(), $pos.index(), type)) return at($pos.pos);
    return at(depth > 0 ? $pos.after(1) : doc.content.size);
  }

  const container = $pos.node(depth - 1);
  const index = $pos.index(depth - 1);
  const isCode = !!parent.type.spec.code;
  if (parent.childCount === 0 && !isCode && container.canReplaceWith(index, index + 1, type)) {
    return { from: $pos.before(), to: $pos.after() };
  }
  const fitsBelow = container.canReplaceWith(index + 1, index + 1, type);
  if (!isCode && $pos.parentOffset < parent.content.size) {
    if ($pos.parentOffset === 0 && container.canReplaceWith(index, index, type)) return at($pos.before());
    if ($pos.parentOffset > 0 && fitsBelow) {
      tr.split($pos.pos);
      return at($pos.pos + 1);
    }
  }
  return at(fitsBelow ? $pos.after() : $pos.after(1));
}

/**
 * Inserts the images of a batch and returns the other files with the position their link goes to once uploaded, so
 * that everything ends up in the order of the batch.
 */
export function placeFiles(editor: TCommentEditor, files: File[], point: TInsertPoint): { file: File; pos: number }[] {
  const start = point === "cursor" ? editor.state.selection.from : blockInsertPos(asDropEditor(editor), point);
  const images = files.filter((file) => isDescriptionImage(file.type));
  if (images.length === 0) return files.map((file) => ({ file, pos: start }));

  const { tr, schema } = editor.state;
  const { from, to } = openLine(tr, start, schema.nodes[IMAGE_NODE]);
  let first = from;
  if (from < to) {
    // the image command replaces the empty line it is pointed into
    first = from + 1;
  } else if (from === 0) {
    // it reads position 0 as "at the cursor", so it gets an empty line to replace
    tr.insert(0, schema.nodes.paragraph.create());
    first = 1;
  }
  if (tr.docChanged) editor.view.dispatch(tr);
  insertImagesAt(asDropEditor(editor), images, first);

  let imagesAbove = 0;
  const others: { file: File; pos: number }[] = [];
  for (const file of files) {
    if (isDescriptionImage(file.type)) imagesAbove += 1;
    else others.push({ file, pos: from + imagesAbove });
  }
  return others;
}

/** Stands before the link, not in it: the editor's link popup acts on the first node of a link only. */
const FILE_ICON = "📎 ";

/** Inserts the link to an uploaded file on its own line at `pos`; returns the position right after that line. */
export function insertFileLink(editor: TCommentEditor, pos: number, link: { name: string; href: string }): number {
  const { schema, selection, tr } = editor.state;
  const mark = schema.marks.link.create({ href: link.href });
  const { from, to } = openLine(tr, pos, schema.nodes.paragraph);
  // a cursor waiting behind the link above moves on to this one, so that typing continues below the files
  const above = tr.doc.resolve(from).nodeBefore;
  const isCursorBehindLink =
    selection.empty &&
    tr.mapping.map(selection.head) === from - 1 &&
    !!above?.isTextblock &&
    !!above.lastChild?.marks.some(({ type }) => type === mark.type);

  const line = schema.nodes.paragraph.create(null, [schema.text(FILE_ICON), schema.text(link.name, [mark])]);
  tr.replaceWith(from, to, line);
  // a file name such as "backup.zip" reads as a web address
  editor.view.dispatch(tr.setMeta("preventAutolink", true));

  // The emoji extension has replaced emoji characters with nodes that carry no marks: link the whole name again.
  const inserted = editor.state.doc.nodeAt(from);
  const end = from + (inserted?.nodeSize ?? 0);
  // the icon is such a node of size 1 now, followed by its space
  const nameAt = from + 1 + (inserted?.firstChild?.isText ? FILE_ICON.length : 2);
  editor.view.dispatch(editor.state.tr.addMark(nameAt, end - 1, mark).setMeta("preventAutolink", true));
  if (isCursorBehindLink) editor.commands.setTextSelection(end - 1);
  return end;
}

/** Takes the image `id` out of the document; false when it is not there (anymore). */
export function removeImage(editor: TCommentEditor, id: string): boolean {
  const { doc, schema, tr } = editor.state;
  let found = -1;
  doc.descendants((node, pos) => {
    if (node.type.name === IMAGE_NODE && node.attrs.id === id) found = pos;
    return found < 0;
  });
  if (found < 0) return false;
  if (doc.resolve(found).parent.childCount === 1) tr.replaceWith(found, found + 1, schema.nodes.paragraph.create());
  else tr.delete(found, found + 1);
  // undo must not bring back an image without a file
  editor.view.dispatch(tr.setMeta("addToHistory", false));
  imageFiles(editor)?.delete(id);
  return true;
}

/**
 * True when an image in the document is uploading (its id is in `running`) or is about to (it still has its dropped
 * file). An image that is broken since an earlier save has neither.
 */
export function hasUploadingImage(
  doc: TDoc,
  running: ReadonlyMap<string, number>,
  fileMap: ReadonlyMap<string, { event: string }> | undefined
): boolean {
  if (running.size === 0 && !fileMap?.size) return false;
  let found = false;
  doc.descendants((node) => {
    if (node.type.name === IMAGE_NODE) {
      const { id, status } = node.attrs;
      found ||= running.has(id) || (status === IMAGE_PENDING && fileMap?.get(id)?.event === "drop");
    }
    return !found;
  });
  return found;
}

type TTransactionEvent = { transaction: TTransaction; appendedTransactions?: readonly TTransaction[] };

/**
 * Follows a waiting position through an edit. Inside a line it moves with the text typed there; between two blocks
 * it stays below the upper one.
 */
export function mapPosition(pos: number, { transaction, appendedTransactions = [] }: TTransactionEvent): number {
  let mapped = pos;
  for (const { before, docChanged, mapping } of [transaction, ...appendedTransactions]) {
    if (!docChanged) continue;
    const isInLine = before.resolve(Math.min(mapped, before.content.size)).parent.isTextblock;
    mapped = mapping.map(mapped, isInLine ? 1 : -1);
  }
  return mapped;
}
