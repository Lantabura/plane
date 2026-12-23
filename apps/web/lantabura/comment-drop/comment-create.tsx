/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ComponentProps } from "react";
// components
import { CommentCreate as UpstreamCommentCreate } from "@/components/comments/comment-create";
// local imports
import { CommentDropZone } from "./comment-drop-zone";

type Props = Omit<ComponentProps<typeof UpstreamCommentCreate>, "submitGate">;

/** The new comment of a work item, as a drop target for files. */
export function CommentCreate(props: Props) {
  const { workspaceSlug, projectId, entityId, activityOperations } = props;
  return (
    <CommentDropZone
      kind="create"
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      issueId={entityId}
      activityOperations={activityOperations}
      // upstream's own root sticks to the bottom on small screens, which only works for the outermost element
      className="sticky bottom-0 z-[4] bg-surface-1 sm:relative sm:z-auto"
    >
      {(form) => <UpstreamCommentCreate {...props} {...form} />}
    </CommentDropZone>
  );
}
