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
import { hasFiles, splitByDescriptionType } from "./files";
import type { TDropOverlayTone } from "./drop-overlay";

type Props = ComponentProps<typeof UpstreamDescriptionInput>;

/**
 * The work item description editor with a drop overlay. The editor inserts images only and ignores any other
 * file without a word (packages/editor/src/plugins/drop.ts), so this says what it accepts while a file is
 * dragged, and after a drop of other files says where they belong. It only observes the drag events: the
 * editor still handles its own drop.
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

  // Both run in the bubble phase, after the editor: ProseMirror ignores an event whose default is already
  // prevented, so a capture-phase preventDefault kept it from inserting the dropped images.
  const handleDragOver = (event: DragEvent) => {
    // a drop outside the editor's own content would make the browser open the file
    if (!disabled && hasFiles(event.dataTransfer?.types)) event.preventDefault();
  };

  const handleDrop = (event: DragEvent) => {
    if (disabled || !hasFiles(event.dataTransfer?.types)) return;
    event.preventDefault();
    const { others } = splitByDescriptionType(Array.from(event.dataTransfer.files));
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
      onDrop={handleDrop}
    >
      <UpstreamDescriptionInput {...props} />
      {isActive && <DropOverlay target="description" {...overlay} />}
    </div>
  );
}
