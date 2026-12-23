/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ComponentProps } from "react";
// components
import { CommentCardEditForm as UpstreamCommentCardEditForm } from "@/components/comments/card/edit-form";
// local imports
import { CommentDropZone } from "./comment-drop-zone";

type Props = Omit<ComponentProps<typeof UpstreamCommentCardEditForm>, "submitGate">;

/** The edit form of a comment, as a drop target for files. */
export function CommentCardEditForm(props: Props) {
  const { workspaceSlug, projectId, comment, activityOperations } = props;
  return (
    <CommentDropZone
      kind="edit"
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      issueId={comment.issue}
      activityOperations={activityOperations}
    >
      {(form) => <UpstreamCommentCardEditForm {...props} {...form} />}
    </CommentDropZone>
  );
}
