/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The uploads of one comment box (no React): the queue of files that become attachments, the images the editor
// uploads itself, and whether the comment may be sent.

// local imports
import type { TCommentEditor, TInsertPoint } from "./comment-editor";
import { hasUploadingImage, imageFiles, insertFileLink, mapPosition, placeFiles, removeImage } from "./comment-editor";

export type TCommentUploadState = {
  blocked: boolean;
  /** Names of the files that are uploading or waiting for it. */
  uploading: { id: number; name: string }[];
};

type THost = {
  /** The editor inside the comment box, once it is there. */
  findEditor: () => TCommentEditor | null;
  /** Also called when nothing changed but an upload has ended: the comment box has to render again (see `settle`). */
  onChange: (state: TCommentUploadState) => void;
  /** All uploads have ended and `count` of them failed. */
  onFailed: (count: number) => void;
};

/** Uploads one file and returns the address of the attachment. */
type TUpload = (file: File) => Promise<string>;

type TWaitingFile = { id: number; name: string; pos: number };

export class CommentUploads {
  private host: THost;
  private editor: TCommentEditor | null = null;
  /** Uploads in flight per image node id; undo can start a second one for the same id. */
  private images = new Map<string, number>();
  private files: TWaitingFile[] = [];
  private queue: Promise<void> = Promise.resolve();
  private nextId = 1;
  private failed = 0;
  private blocked = false;

  constructor(host: THost) {
    this.host = host;
  }

  /** Starts to follow the editor. Called before anything that inserts files; cheap when nothing changed. */
  attach = (): TCommentEditor | null => {
    const editor = this.host.findEditor();
    if (editor !== this.editor) {
      this.editor?.off("transaction", this.onTransaction);
      this.editor = editor;
      editor?.on("transaction", this.onTransaction);
    }
    return editor && !editor.isDestroyed ? editor : null;
  };

  /**
   * The comment box closed or shows another work item. Running uploads end as attachments of their work item, without
   * a link.
   */
  detach = (): void => {
    this.editor?.off("transaction", this.onTransaction);
    this.editor = null;
    this.files = [];
    this.failed = 0;
    this.blocked = false;
    this.publish();
  };

  /** True while a file of this comment uploads or an image in it does. */
  isBlocked = (): boolean => {
    if (this.files.length > 0) return true;
    const editor = this.attach();
    return !!editor && hasUploadingImage(editor.state.doc, this.images, imageFiles(editor));
  };

  /** Runs the editor's upload of the image node `id`. */
  trackImage = async <T>(id: string, upload: () => Promise<T>): Promise<T> => {
    this.attach();
    this.images.set(id, (this.images.get(id) ?? 0) + 1);
    this.refresh();
    try {
      return await upload();
    } catch (error) {
      const editor = this.attach();
      if (editor && removeImage(editor, id)) this.failed += 1;
      throw error;
    } finally {
      this.afterEditor(() => {
        const left = (this.images.get(id) ?? 1) - 1;
        if (left > 0) this.images.set(id, left);
        else this.images.delete(id);
      });
    }
  };

  /** Inserts the images of a drop or paste, and uploads the other files one after another. */
  add = (files: File[], point: TInsertPoint, upload: TUpload, onUploaded: () => void): void => {
    const editor = this.attach();
    if (!editor?.isEditable) return;
    const batch = placeFiles(editor, files, point).map(({ file, pos }) => ({
      file,
      waiting: { id: this.nextId++, name: file.name, pos },
    }));
    this.files = [...this.files, ...batch.map(({ waiting }) => waiting)];
    this.refresh();
    if (batch.length === 0) return;
    this.publish();

    const run = async () => {
      let uploaded = 0;
      for (const { file, waiting } of batch) {
        try {
          // oxlint-disable-next-line eslint/no-await-in-loop -- one after another, like the attachments section
          const href = await upload(file);
          uploaded += 1;
          this.insertLink(waiting, href);
        } catch {
          this.failed += 1;
        }
        this.files = this.files.filter((other) => other !== waiting);
        this.publish();
        this.afterEditor();
      }
      if (uploaded > 0) onUploaded();
    };
    this.queue = this.queue.then(run, run);
  };

  private insertLink(waiting: TWaitingFile, href: string) {
    // not in the list anymore after `detach`
    if (!this.files.includes(waiting)) return;
    const editor = this.attach();
    if (!editor?.isEditable) return;
    const { pos } = waiting;
    const samePlace = this.files.filter((other) => other !== waiting && other.pos === pos);
    const end = insertFileLink(editor, pos, { name: waiting.name, href });
    // the files that wait for the same place follow below
    for (const other of samePlace) other.pos = end;
  }

  private onTransaction = (event: Parameters<typeof mapPosition>[1]) => {
    if (event.transaction.docChanged || event.appendedTransactions?.length) {
      for (const file of this.files) file.pos = mapPosition(file.pos, event);
    }
    this.refresh();
  };

  private refresh() {
    const blocked = this.isBlocked();
    if (blocked === this.blocked) return;
    if (!blocked) {
      this.afterEditor();
      return;
    }
    this.blocked = true;
    this.publish();
  }

  /**
   * An image upload ends in the editor in steps: the image gets its source, then `uploadInProgress` is cleared. Both
   * must have happened before the comment may be sent, so this waits for the end of the current task.
   */
  private afterEditor(change?: () => void) {
    setTimeout(() => {
      change?.();
      this.settle();
    }, 0);
  }

  private settle() {
    this.blocked = this.isBlocked();
    if (!this.blocked) {
      // One flag for all images of the editor: it stays set for an image deleted while it uploads.
      if (this.editor && !this.editor.isDestroyed && this.editor.storage.utility) {
        this.editor.storage.utility.uploadInProgress = false;
      }
      if (this.failed > 0) this.host.onFailed(this.failed);
      this.failed = 0;
    }
    // Always: the comment box reads `uploadInProgress` while it renders.
    this.publish();
  }

  private publish() {
    this.host.onChange({ blocked: this.blocked, uploading: this.files.map(({ id, name }) => ({ id, name })) });
  }
}
