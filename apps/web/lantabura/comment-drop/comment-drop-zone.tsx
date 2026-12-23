/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ClipboardEvent, DragEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react";
import { CircularProgress } from "@makeplane/propel/components/circular-progress";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TCommentsOperations } from "@plane/types";
import { cn, getFileURL } from "@plane/utils";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useFileSize } from "@/hooks/use-file-size";
// local imports
import { getFileDragState, isPointerIn, useFileDrag } from "../drop-zone/drag-state";
import { DropOverlay } from "../drop-zone/drop-overlay";
import { editorIn } from "../drop-zone/editor-drop";
import {
  formatMegabytes,
  hasFiles,
  isDescriptionImage,
  MAX_FILES_PER_DROP,
  planBatch,
  skipNotices,
} from "../drop-zone/files";
import type { TCommentEditor, TInsertPoint } from "./comment-editor";
import type { TCommentUploadState } from "./comment-uploads";
import { CommentUploads } from "./comment-uploads";

/** Tells the upstream comment form to hold the comment back while its files upload. */
type TSubmitGate = { blocked: boolean; isBlocked: () => boolean };

type Props = {
  kind: "create" | "edit";
  workspaceSlug: string;
  projectId: string | undefined;
  /** Work item the comment belongs to: the files that are not images become its attachments. */
  issueId: string | undefined;
  activityOperations: TCommentsOperations;
  className?: string;
  /** Renders the upstream comment form. */
  children: (form: { activityOperations: TCommentsOperations; submitGate: TSubmitGate }) => ReactNode;
};

/**
 * Drop and paste target around a comment form. Images go into the comment, through the editor's own upload; other
 * files become attachments of the work item and the comment gets a link to them.
 */
export const CommentDropZone = observer(function CommentDropZone(props: Props) {
  const { kind, workspaceSlug, projectId, issueId, activityOperations, className, children } = props;
  // refs
  const containerRef = useRef<HTMLDivElement>(null);
  const reportFailedRef = useRef<(count: number) => void>(() => {});
  // states
  const [state, setState] = useState<TCommentUploadState>({ blocked: false, uploading: [] });
  const [uploads] = useState(
    () =>
      new CommentUploads({
        findEditor: () => editorIn(containerRef.current) as unknown as TCommentEditor | null,
        onChange: setState,
        onFailed: (count) => reportFailedRef.current(count),
      })
  );
  // hooks
  const { t } = useTranslation();
  const drag = useFileDrag();
  const { maxFileSize } = useFileSize();
  const {
    attachment: { createAttachment },
    fetchActivities,
  } = useIssueDetail();
  // derived values
  const isActive = drag.active;
  const isOver = isActive && isPointerIn(containerRef.current, drag);

  useEffect(() => {
    reportFailedRef.current = (count) =>
      setToast({
        type: "error",
        title: t("toast.error"),
        message: t("lantabura.drop_zone.comment_upload_failed", { count }),
      });
  }, [t]);

  useEffect(() => () => uploads.detach(), [uploads, issueId]);

  const trackedOperations = useMemo<TCommentsOperations>(
    () => ({
      ...activityOperations,
      uploadCommentAsset: (blockId, file, commentId) =>
        uploads.trackImage(blockId, () => activityOperations.uploadCommentAsset(blockId, file, commentId)),
    }),
    [activityOperations, uploads]
  );

  // a new object after every change of the uploads, so that the form renders again
  const submitGate = useMemo<TSubmitGate>(
    () => ({ blocked: state.blocked, isBlocked: uploads.isBlocked }),
    [state, uploads]
  );

  const takeFiles = useCallback(
    (files: File[], point: TInsertPoint) => {
      const plan = planBatch(files, maxFileSize);
      for (const notice of skipNotices(plan, maxFileSize)) {
        setToast({
          type: "warning",
          title: t("lantabura.drop_zone.skipped_title"),
          message: t(`lantabura.drop_zone.${notice.key}`, notice.values),
        });
      }
      if (plan.upload.length === 0) return;
      uploads.add(
        plan.upload,
        point,
        async (file) => {
          if (!projectId || !issueId) throw new Error("Missing fields");
          const attachment = await createAttachment(workspaceSlug, projectId, issueId, file);
          // absolute: the link also has to work in an e-mail
          return new URL(getFileURL(attachment.asset_url) ?? "", window.location.origin).href;
        },
        () => {
          if (projectId && issueId) void fetchActivities(workspaceSlug, projectId, issueId);
        }
      );
    },
    [workspaceSlug, projectId, issueId, maxFileSize, uploads, createAttachment, fetchActivities, t]
  );

  // Capture phase and stopped: neither the editor nor its image placeholders may take the files as well. An image
  // dragged inside the page may list "Files" too, but it is not an active file drag.
  const takeFileDrag = (event: DragEvent): boolean => {
    if (!getFileDragState().active || !hasFiles(event.dataTransfer?.types)) return false;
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
    takeFiles(Array.from(event.dataTransfer.files), { left: event.clientX, top: event.clientY });
  };

  const handlePaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0 || !(event.target instanceof Element) || !event.target.closest(".ProseMirror")) return;
    // the editor takes a single image itself; it would put several out of order in the middle of a line
    if (files.length === 1 && isDescriptionImage(files[0].type) && planBatch(files, maxFileSize).upload.length === 1) {
      uploads.attach();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    takeFiles(files, "cursor");
  };

  return (
    <div
      ref={containerRef}
      data-lantabura-comment-box={kind}
      className={cn(
        "relative [&>[data-lantabura-drop-target]]:rounded-xl [&>[data-lantabura-drop-target]]:py-1.5",
        className
      )}
      onDragEnterCapture={takeFileDrag}
      onDragOverCapture={handleDragOver}
      onDragLeaveCapture={takeFileDrag}
      onDropCapture={handleDrop}
      onPasteCapture={handlePaste}
    >
      {children({ activityOperations: trackedOperations, submitGate })}
      {state.uploading.length > 0 && (
        <div role="status" className="flex flex-col gap-1 px-3 pt-2 text-body-xs-regular text-secondary">
          {state.uploading.map(({ id, name }) => (
            <div key={id} data-lantabura-comment-uploading className="flex min-w-0 items-center gap-2">
              <CircularProgress value={0} indeterminate size="sm" variant="brand" aria-label={name} />
              <span className="truncate">{t("lantabura.drop_zone.comment_uploading", { name })}</span>
            </div>
          ))}
        </div>
      )}
      {isActive && (
        <DropOverlay
          target="comment"
          tone={isOver ? "hover" : "idle"}
          title={isOver ? t("lantabura.drop_zone.drop_here") : undefined}
          caption={t("lantabura.drop_zone.comment_caption", {
            size: formatMegabytes(maxFileSize),
            max: MAX_FILES_PER_DROP,
          })}
        />
      )}
    </div>
  );
});
