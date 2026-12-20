/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ComponentProps } from "react";
import { observer } from "mobx-react";
// components
import { IssueAttachmentItemList as UpstreamAttachmentItemList } from "@/components/issues/attachment/attachment-item-list";
// local imports
import { AttachmentsDropTarget } from "./attachments-drop-target";

type Props = ComponentProps<typeof UpstreamAttachmentItemList>;

/** The attachments list of a work item, as a drop target for several files at once. */
export const IssueAttachmentItemList = observer(function IssueAttachmentItemList(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled, issueServiceType } = props;
  return (
    <AttachmentsDropTarget
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      issueId={issueId}
      issueServiceType={issueServiceType}
      disabled={disabled}
    >
      <UpstreamAttachmentItemList {...props} />
    </AttachmentsDropTarget>
  );
});
