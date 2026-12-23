/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A real tiptap editor for the unit tests, without a DOM. Its image and emoji extensions copy the behaviour of
// packages/editor that this module depends on (custom-image/extension.tsx, emoji/emoji.ts).

import { createRequire } from "node:module";
import type { TCommentEditor } from "./comment-editor";

// tiptap is a dependency of the editor package, not of this app
const requireFromEditor = createRequire(new URL("../../../../packages/editor/package.json", import.meta.url));
/* oxlint-disable typescript/no-explicit-any -- the modules are resolved at run time, without types */
const { Editor, Extension, Mark, Node }: any = requireFromEditor("@tiptap/core");
const { Plugin }: any = requireFromEditor("@tiptap/pm/state");

type THit = { pos: number; inside: number } | null;

const block = (name: string, config: object) => Node.create({ name, group: "block", ...config });

const Image = block("imageComponent", {
  atom: true,
  addAttributes: () => ({ id: { default: null }, src: { default: null }, status: { default: "pending" } }),
  addStorage: () => ({ fileMap: new Map() }),
  addCommands() {
    return {
      insertImageComponent:
        ({ file, pos, event }: { file: File; pos: number; event: string }) =>
        ({ commands }: any) => {
          const { fileMap } = (this as any).storage;
          const id = `img-${file.name}`;
          fileMap.set(id, { event, file });
          const content = { type: "imageComponent", attrs: { id } };
          return pos ? commands.insertContentAt(pos, content) : commands.insertContent(content);
        },
    };
  },
});

const EmojiCharacters = Extension.create({
  name: "emojiCharacters",
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: (_transactions: any, _oldState: any, { doc, schema, tr }: any) => {
        doc.descendants((node: any, pos: number) => {
          for (const match of node.text?.matchAll(/📎|🎉/gu) ?? []) {
            const from = tr.mapping.map(pos + match.index);
            tr.replaceRangeWith(from, from + match[0].length, schema.nodes.emoji.create({ name: match[0] }));
          }
        });
        return tr.docChanged ? tr : null;
      },
    }),
  ],
});

const EXTENSIONS = [
  Node.create({ name: "doc", topNode: true, content: "block+" }),
  block("paragraph", { content: "inline*" }),
  block("codeBlock", { content: "text*", marks: "", code: true }),
  block("bulletList", { content: "listItem+" }),
  Node.create({ name: "listItem", content: "paragraph block*" }),
  Node.create({ name: "text", group: "inline" }),
  Node.create({ name: "emoji", group: "inline", inline: true, addAttributes: () => ({ name: { default: null } }) }),
  Mark.create({ name: "link", inclusive: false, addAttributes: () => ({ href: { default: null } }) }),
  Extension.create({ name: "utility", addStorage: () => ({ uploadInProgress: false }) }),
  Image,
  EmojiCharacters,
];

export const p = (text = "") => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
export const code = (text: string) => ({ type: "codeBlock", content: [{ type: "text", text }] });
export const list = (...items: string[]) => ({
  type: "bulletList",
  content: items.map((text) => ({ type: "listItem", content: [p(text)] })),
});
export const img = (id: string, status = "pending", src: string | null = null) => ({
  type: "imageComponent",
  attrs: { id, status, src },
});

export function createTestEditor(content: object[] = [p()], hit: THit = null): TCommentEditor {
  const editor = new Editor({ element: null, extensions: EXTENSIONS, content: { type: "doc", content } });
  // Without a DOM tiptap stands in for the view, and leaves out the plugins and `posAtCoords`.
  const { view } = editor;
  view.posAtCoords = () => hit;
  Object.defineProperty(editor, "view", { value: view });
  let isDestroyed = false;
  editor.on("destroy", () => {
    isDestroyed = true;
  });
  Object.defineProperty(editor, "isDestroyed", { get: () => isDestroyed });
  view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

const render = (node: any): string => {
  if (node.type === "imageComponent") return `[${node.attrs.id}]`;
  if (node.type === "text" || node.type === "emoji") {
    const text = node.text ?? `:${node.attrs.name}:`;
    return node.marks?.length ? `<a>${text}</a>` : text;
  }
  const inner = (node.content ?? []).map(render);
  if (node.type === "paragraph") return inner.join("").replaceAll("</a><a>", "");
  return `${node.type}(${inner.join("|")})`;
};

/** The document as one line per block; `<a>` marks what the link covers. */
export const show = (editor: TCommentEditor): string[] => ((editor.getJSON() as any).content as any[]).map(render);

export const pngFile = (name: string) => new File(["x"], name, { type: "image/png" });
export const pdfFile = (name: string) => new File(["x"], name, { type: "application/pdf" });
