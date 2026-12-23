/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ClipboardEvent, ComponentProps, DragEvent } from "react";
import { useRef } from "react";
import { observer } from "mobx-react";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import { cn } from "@plane/utils";
// components
import { DescriptionInput as UpstreamDescriptionInput } from "@/components/editor/rich-text/description-input";
// hooks
import { useFileSize } from "@/hooks/use-file-size";
// local imports
import { DropOverlay } from "./drop-overlay";
import { isPointerIn, useFileDrag } from "./drag-state";
import type { TDropEditor } from "./editor-drop";
import { editorIn, insertDroppedImages, insertImagesAt } from "./editor-drop";
import type { TBatchPlan } from "./files";
import { hasFiles, planBatch, skipNotices, splitByDescriptionType } from "./files";
import type { TDropOverlayTone } from "./drop-overlay";

type Props = ComponentProps<typeof UpstreamDescriptionInput>;

/** What a paste needs of the editor on top of `TDropEditor`: the cursor and the block it is in. */
type TPasteEditor = TDropEditor & {
  state: {
    selection: {
      from: number;
      $from: { parent: { isTextblock: boolean; childCount: number; type: { spec: { code?: boolean } } } };
    };
  };
};

/** Inserts `images` in order at the cursor, as the editor's own paste does. */
const insertImagesAtCursor = (editor: TPasteEditor, images: File[]) => {
  const { from, $from } = editor.state.selection;
  const { parent } = $from;
  // The first image replaces an empty paragraph but splits any other text block: it then stands behind the end of
  // that block, one position further, and the next ones have to follow it there.
  const splits = parent.isTextblock && (parent.childCount > 0 || !!parent.type.spec.code);
  if (!splits) {
    insertImagesAt(editor, images, from);
    return;
  }
  if (insertImagesAt(editor, images.slice(0, 1), from) > 0) insertImagesAt(editor, images.slice(1), from + 2);
};

/**
 * The work item description editor with a drop overlay. It says what the description accepts while a file is
 * dragged, takes the drop itself (anywhere in the zone, see editor-drop.ts) and puts the images on their own line,
 * and after a drop or paste of other files says where they belong. Images over the limits are skipped with a toast,
 * before the editor would `alert()`.
 */
export const DescriptionInput = observer(function DescriptionInput(props: Props) {
  const { disabled } = props;
  // refs
  const containerRef = useRef<HTMLDivElement>(null);
  // hooks
  const { t } = useTranslation();
  const drag = useFileDrag();
  const { maxFileSize } = useFileSize();
  // derived values
  const isActive = drag.active && !disabled;
  const isOver = isActive && isPointerIn(containerRef.current, drag);

  const notifySkipped = (plan: TBatchPlan<File>) => {
    for (const notice of skipNotices(plan, maxFileSize)) {
      setToast({
        type: "warning",
        title: t("lantabura.drop_zone.skipped_title"),
        message: t(`lantabura.drop_zone.${notice.key}`, notice.values),
      });
    }
  };

  const notifyNotInserted = (count: number) => {
    if (count === 0) return;
    setToast({
      type: "warning",
      title: t("lantabura.drop_zone.not_inserted_title"),
      message: t("lantabura.drop_zone.not_inserted", { count }),
    });
  };

  const handleDragOver = (event: DragEvent) => {
    // a drop outside the editor's own content would make the browser open the file
    if (!disabled && hasFiles(event.dataTransfer?.types)) event.preventDefault();
  };

  // Capture phase, before the editor: a prevented drop is one ProseMirror leaves alone, so the images are not
  // inserted twice. Without the editor (still loading) the drop goes on to it unchanged.
  const handleDrop = (event: DragEvent) => {
    if (disabled || !hasFiles(event.dataTransfer?.types)) return;
    const editor = editorIn(containerRef.current);
    if (!editor) return;
    event.preventDefault();
    const { images, others } = splitByDescriptionType(Array.from(event.dataTransfer.files));
    const plan = planBatch(images, maxFileSize);
    if (plan.upload.length > 0) {
      insertDroppedImages(editor, plan.upload, { left: event.clientX, top: event.clientY });
    }
    notifySkipped(plan);
    notifyNotInserted(others.length);
  };

  // Capture phase, before the editor. Its own paste handler inserts a single image; it puts several
  // out of order in the middle of a line, and answers one over the limit with an `alert()`.
  const handlePaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (disabled || files.length === 0) return;
    // not a field of a menu around the text
    if (!(event.target instanceof Element) || !event.target.closest(".ProseMirror")) return;
    const editor = editorIn(containerRef.current) as TPasteEditor | null;
    if (!editor?.isEditable) return;
    const { images, others } = splitByDescriptionType(files);
    const plan = planBatch(images, maxFileSize);
    if (images.length > 1 || plan.upload.length < images.length) {
      event.preventDefault();
      event.stopPropagation();
      if (plan.upload.length > 0) insertImagesAtCursor(editor, plan.upload);
      notifySkipped(plan);
    }
    notifyNotInserted(others.length);
  };

  let overlay: { tone: TDropOverlayTone; title?: string; caption: string } = {
    tone: isOver ? "hover" : "idle",
    title: isOver ? t("lantabura.drop_zone.drop_here") : undefined,
    caption: t("lantabura.drop_zone.description_caption"),
  };
  if (drag.kind === "other") {
    overlay = { tone: "warning", caption: t("lantabura.drop_zone.description_images_only") };
  } else if (drag.kind === "mixed") {
    overlay = { tone: "warning", caption: t("lantabura.drop_zone.description_mixed") };
  }

  return (
    <div
      ref={containerRef}
      className={cn("relative", { "min-h-24": isActive })}
      onDragOver={handleDragOver}
      onDropCapture={handleDrop}
      onPasteCapture={handlePaste}
    >
      <UpstreamDescriptionInput {...props} />
      {isActive && <DropOverlay target="description" {...overlay} />}
    </div>
  );
});
