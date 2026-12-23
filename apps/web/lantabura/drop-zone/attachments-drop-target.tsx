/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { DragEvent, ReactNode } from "react";
import { useRef } from "react";
import { observer } from "mobx-react";
import { useTranslation } from "@plane/i18n";
import type { TIssueServiceType } from "@plane/types";
import { cn } from "@plane/utils";
// local imports
import { DropOverlay } from "./drop-overlay";
import { isPointerIn, useFileDrag } from "./drag-state";
import { formatMegabytes, hasFiles } from "./files";
import { useAttachmentBatchUpload } from "./use-batch-upload";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  issueServiceType?: TIssueServiceType;
  disabled?: boolean;
  /** See `useAttachmentBatchUpload`. */
  isWidget?: boolean;
  /** Room for the overlay when there is nothing to cover. */
  className?: string;
  children?: ReactNode;
};

/**
 * Drop target of a work item's attachments: any number of files (the batch rules decide how many upload).
 * It takes the file drag events before the upstream single-file dropzone inside it sees them, so that one
 * never reacts to a file drag, and draws the overlay itself.
 */
export const AttachmentsDropTarget = observer(function AttachmentsDropTarget(props: Props) {
  const { workspaceSlug, projectId, issueId, issueServiceType, disabled, isWidget, className, children } = props;
  // refs
  const containerRef = useRef<HTMLDivElement>(null);
  // hooks
  const { t } = useTranslation();
  const drag = useFileDrag();
  const { uploadFiles, maxFileSize, maxFiles } = useAttachmentBatchUpload({
    workspaceSlug,
    projectId,
    issueId,
    issueServiceType,
    isWidget,
  });
  // derived values
  const isActive = drag.active && !disabled;
  const isOver = isActive && isPointerIn(containerRef.current, drag);

  const takeFileDrag = (event: DragEvent): boolean => {
    if (disabled || !hasFiles(event.dataTransfer?.types)) return false;
    event.stopPropagation();
    return true;
  };

  const handleDragOver = (event: DragEvent) => {
    // allows the drop
    if (takeFileDrag(event)) event.preventDefault();
  };

  const handleDrop = (event: DragEvent) => {
    if (!takeFileDrag(event)) return;
    event.preventDefault();
    // the list is emptied once the event ends
    uploadFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      ref={containerRef}
      className={cn("relative", { "min-h-24": isActive }, className)}
      onDragEnterCapture={takeFileDrag}
      onDragOverCapture={handleDragOver}
      onDragLeaveCapture={takeFileDrag}
      onDropCapture={handleDrop}
    >
      {children}
      {isActive && (
        <DropOverlay
          target="attachments"
          tone={isOver ? "hover" : "idle"}
          title={isOver ? t("lantabura.drop_zone.drop_here") : undefined}
          caption={t("lantabura.drop_zone.attachments_caption", { size: formatMegabytes(maxFileSize), max: maxFiles })}
        />
      )}
    </div>
  );
});
