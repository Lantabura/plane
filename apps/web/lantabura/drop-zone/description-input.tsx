/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ComponentProps, DragEvent } from "react";
import { useRef } from "react";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import { cn } from "@plane/utils";
// components
import { DescriptionInput as UpstreamDescriptionInput } from "@/components/editor/rich-text/description-input";
// local imports
import { DropOverlay } from "./drop-overlay";
import { isPointerIn, useFileDrag } from "./drag-state";
import { editorIn, insertDroppedImages } from "./editor-drop";
import { hasFiles, splitByDescriptionType } from "./files";
import type { TDropOverlayTone } from "./drop-overlay";

type Props = ComponentProps<typeof UpstreamDescriptionInput>;

/**
 * The work item description editor with a drop overlay. It says what the description accepts while a file is
 * dragged, takes the drop itself (anywhere in the zone, see editor-drop.ts) and puts the images on their own line,
 * and after a drop of other files says where they belong.
 */
export function DescriptionInput(props: Props) {
  const { disabled } = props;
  // refs
  const containerRef = useRef<HTMLDivElement>(null);
  // hooks
  const { t } = useTranslation();
  const drag = useFileDrag();
  // derived values
  const isActive = drag.active && !disabled;
  const isOver = isActive && isPointerIn(containerRef.current, drag);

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
    if (images.length > 0) insertDroppedImages(editor, images, { left: event.clientX, top: event.clientY });
    if (others.length === 0) return;
    setToast({
      type: "warning",
      title: t("lantabura.drop_zone.not_inserted_title"),
      message: t("lantabura.drop_zone.not_inserted", { count: others.length }),
    });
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
    >
      <UpstreamDescriptionInput {...props} />
      {isActive && <DropOverlay target="description" {...overlay} />}
    </div>
  );
}
