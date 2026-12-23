/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Where the images dropped on the description go. Upstream inserts them at the exact drop point, which splits
// the paragraph under the pointer, and does nothing when the pointer is not over the text (the drop zone is
// taller than a short description). The fork puts them on their own line: after the block under the pointer,
// or at the end of the description.

/** The parts of the tiptap editor this uses (packages/editor, the `imageComponent` extension). */
export type TDropEditor = {
  isEditable: boolean;
  state: {
    doc: { content: { size: number }; resolve: (pos: number) => { depth: number; after: (depth: number) => number } };
  };
  view: { posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null };
  commands: { insertImageComponent?: (props: { file: File; pos: number; event: "drop" }) => boolean };
};

/** The editor of the first ProseMirror view inside `container` (tiptap sets it on the view's element). */
export function editorIn(container: Element | null): TDropEditor | null {
  const dom = container?.querySelector(".ProseMirror") as (Element & { editor?: TDropEditor }) | null | undefined;
  const editor = dom?.editor;
  return editor?.commands.insertImageComponent ? editor : null;
}

/** Position for a new block at the pointer: after the top-level block under it, else the end of the document. */
export function blockInsertPos(editor: TDropEditor, point: { left: number; top: number }): number {
  const end = editor.state.doc.content.size;
  const hit = editor.view.posAtCoords(point);
  if (!hit) return end;
  const $pos = editor.state.doc.resolve(hit.pos);
  // depth 0 is already between two blocks
  return $pos.depth > 0 ? $pos.after(1) : hit.pos;
}

/** Inserts `images` one under the other from `at` on; returns how many the editor took. */
export function insertImagesAt(editor: TDropEditor, images: File[], at: number): number {
  if (!editor.commands.insertImageComponent || !editor.isEditable) return 0;
  let pos = at;
  let inserted = 0;
  for (const file of images) {
    // the image component is a leaf block of size 1
    pos = Math.min(pos, editor.state.doc.content.size);
    // `editor.commands` is read again for each image: its commands share one transaction built from the state
    // at the time it was read, so a second call through the same object dispatched a stale transaction and
    // the first image was lost
    if (editor.commands.insertImageComponent?.({ file, pos, event: "drop" })) {
      inserted += 1;
      pos += 1;
    }
  }
  return inserted;
}

/** Inserts `images` one under the other at the drop point; returns how many the editor took. */
export const insertDroppedImages = (
  editor: TDropEditor,
  images: File[],
  point: { left: number; top: number }
): number => insertImagesAt(editor, images, blockInsertPos(editor, point));
