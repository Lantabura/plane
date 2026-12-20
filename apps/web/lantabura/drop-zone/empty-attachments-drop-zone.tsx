/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import type { TIssueServiceType } from "@plane/types";
import { EIssueServiceType } from "@plane/types";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
// local imports
import { AttachmentsDropTarget } from "./attachments-drop-target";
import { useFileDrag } from "./drag-state";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled: boolean;
  issueServiceType?: TIssueServiceType;
  /** The attachments widget is switched off for this view. */
  hidden?: boolean;
};

/**
 * Upstream shows the attachments section (and with it the only attachments drop target) only when the work item
 * has attachments or uploads. While a file is dragged and that section is missing or collapsed, this stands in
 * for it, so the first attachment can be dropped too.
 */
export const EmptyAttachmentsDropZone = observer(function EmptyAttachmentsDropZone(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled, issueServiceType = EIssueServiceType.ISSUES, hidden } = props;
  // hooks
  const drag = useFileDrag();
  const {
    openWidgets,
    attachment: { getAttachmentsCountByIssueId, getAttachmentsUploadStatusByIssueId },
  } = useIssueDetail(issueServiceType);
  // derived values
  const hasSection =
    getAttachmentsCountByIssueId(issueId) > 0 || (getAttachmentsUploadStatusByIssueId(issueId)?.length ?? 0) > 0;
  const isSectionOpen = hasSection && openWidgets.includes("attachments");

  if (!drag.active || disabled || hidden || isSectionOpen) return null;
  return (
    <AttachmentsDropTarget
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      issueId={issueId}
      issueServiceType={issueServiceType}
      className="min-h-20"
    />
  );
});
