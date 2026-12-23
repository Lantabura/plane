/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useDropzone } from "react-dropzone";
import { useTranslation } from "@plane/i18n";
import { cn } from "@plane/utils";
// components
import { IssueAttachmentsList } from "@/components/issues/attachment/attachments-list";
import { useAttachmentOperations } from "@/components/issues/issue-detail-widgets/attachments/helper";
// local imports
import { AttachmentsDropTarget } from "./attachments-drop-target";
import { useAttachmentBatchUpload } from "./use-batch-upload";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled?: boolean;
};

/**
 * The attachments of an intake work item. Replaces upstream's `IssueAttachmentRoot` (one file at a time, English
 * text): a picker and a drop target for several files, around upstream's list of cards.
 */
export const IntakeAttachmentRoot = observer(function IntakeAttachmentRoot(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled = false } = props;
  // hooks
  const { t } = useTranslation();
  const attachmentHelpers = useAttachmentOperations(workspaceSlug, projectId, issueId);
  const { uploadFiles } = useAttachmentBatchUpload({ workspaceSlug, projectId, issueId, isWidget: false });
  // Only the picker: drops belong to AttachmentsDropTarget. No `maxSize`, the batch rules report large files.
  const { getRootProps, getInputProps } = useDropzone({
    onDrop: uploadFiles,
    multiple: true,
    noDrag: true,
    disabled,
  });
  // derived values
  const isUploading = (attachmentHelpers.snapshot.uploadStatus?.length ?? 0) > 0;

  return (
    <div className="relative space-y-3" data-lantabura-intake-attachments>
      <h3 className="text-body-sm-medium">{t("common.attachments")}</h3>
      <AttachmentsDropTarget
        workspaceSlug={workspaceSlug}
        projectId={projectId}
        issueId={issueId}
        disabled={disabled}
        isWidget={false}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          <div
            {...getRootProps({ role: "button", "aria-disabled": disabled })}
            className={cn(
              "flex h-[60px] items-center justify-center rounded-lg border border-dashed border-accent-strong bg-accent-subtle px-4 text-center text-body-xs-regular text-accent-primary transition-colors",
              disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-accent-subtle-hover"
            )}
          >
            <input {...getInputProps()} />
            {isUploading ? t("lantabura.drop_zone.intake_uploading") : t("lantabura.drop_zone.intake_pick")}
          </div>
          <IssueAttachmentsList issueId={issueId} disabled={disabled} attachmentHelpers={attachmentHelpers} />
        </div>
      </AttachmentsDropTarget>
    </div>
  );
});
