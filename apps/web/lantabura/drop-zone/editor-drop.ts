/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Where the images dropped on the description or a comment go. Upstream inserts them at the exact drop point, which splits
// the paragraph under the pointer, and does nothing when the pointer is not over the text (the drop zone is
// taller than a short description). The fork puts them on their own line: after the block under the pointer,
// or at the end of the text. In an empty text the first one takes the place of the empty line.

type TDropNode = {
  isTextblock: boolean;
  childCount: number;
  nodeSize: number;
  type: { spec: { code?: boolean } };
};

/** The parts of the tiptap editor this uses (packages/editor, the `imageComponent` extension). */
export type TDropEditor = {
  isEditable: boolean;
  state: {
    doc: {
      childCount: number;
      firstChild: TDropNode | null;
      content: { size: number };
      nodeAt: (pos: number) => TDropNode | null;
      resolve: (pos: number) => { depth: number; parent: TDropNode; after: (depth: number) => number };
    };
  };
  view: {
    /** `inside`: position of the innermost node around `pos`, -1 at the top level. */
    posAtCoords: (coords: { left: number; top: number }) => { pos: number; inside: number } | null;
  };
  commands: { insertImageComponent?: (props: { file: File; pos: number; event: "drop" }) => boolean };
};

/** The editor of the first ProseMirror view inside `container` (tiptap sets it on the view's element). */
export function editorIn(container: Element | null): TDropEditor | null {
  const dom = container?.querySelector(".ProseMirror") as (Element & { editor?: TDropEditor }) | null | undefined;
  const editor = dom?.editor;
  return editor?.commands.insertImageComponent ? editor : null;
}

/** A line without content; tiptap replaces it when a block is inserted inside it (`insertContentAt`). */
const isEmptyLine = (node: TDropNode): boolean => node.isTextblock && node.childCount === 0 && !node.type.spec.code;

/** True when the document is one empty line. */
export const isBlankDoc = (doc: TDropEditor["state"]["doc"]): boolean =>
  doc.childCount === 1 && doc.firstChild !== null && isEmptyLine(doc.firstChild);

/**
 * Position for a new block at the pointer: after the top-level block under it, else the end of the document. In a
 * blank document it is inside the empty line, which the new block then replaces. Never 0, which the image command
 * reads as "at the cursor".
 */
export function blockInsertPos(editor: TDropEditor, point: { left: number; top: number }): number {
  const { doc } = editor.state;
  if (isBlankDoc(doc)) return 1;
  const hit = editor.view.posAtCoords(point);
  if (!hit) return doc.content.size;
  const $pos = doc.resolve(hit.pos);
  if ($pos.depth > 0) return $pos.after(1);
  // depth 0 is between two blocks, or on a block without text (an image), whose top half gives the position before it
  if (hit.inside >= 0) return hit.inside + (doc.nodeAt(hit.inside)?.nodeSize ?? 0);
  return hit.pos > 0 ? hit.pos : (doc.firstChild?.nodeSize ?? 0);
}

/** Inserts `images` one under the other from `at` on; returns how many the editor took. */
export function insertImagesAt(editor: TDropEditor, images: File[], at: number): number {
  if (!editor.commands.insertImageComponent || !editor.isEditable) return 0;
  let pos = at;
  let inserted = 0;
  for (const file of images) {
    // the image component is a leaf block of size 1
    pos = Math.min(pos, editor.state.doc.content.size);
    // an image that takes the place of an empty line ends where `pos` was
    const step = isEmptyLine(editor.state.doc.resolve(pos).parent) ? 0 : 1;
    // `editor.commands` is read again for each image: its commands share one transaction built from the state
    // at the time it was read, so a second call through the same object dispatched a stale transaction and
    // the first image was lost
    if (editor.commands.insertImageComponent?.({ file, pos, event: "drop" })) {
      inserted += 1;
      pos += step;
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
