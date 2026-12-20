/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssueServiceType } from "@plane/types";

/** Which attachment of which work item the lightbox shows. `null`: closed. */
export type TPreviewTarget = {
  issueId: string;
  attachmentId: string;
  /** Which detail store holds the work item: work items (default) or epics. */
  serviceType?: TIssueServiceType;
};

// One lightbox for the whole app (mounted in the workspace layout), opened from the attachment rows of the peek
// view and of the full work item page. A tiny external store, so a row needs one call and no state of its own.
let target: TPreviewTarget | null = null;
const listeners = new Set<() => void>();

const publish = (next: TPreviewTarget | null) => {
  target = next;
  listeners.forEach((listener) => listener());
};

export const openAttachmentPreview = (next: TPreviewTarget) => {
  if (target && target.issueId === next.issueId && target.attachmentId === next.attachmentId) return;
  publish(next);
};

export const closeAttachmentPreview = () => {
  if (target) publish(null);
};

export const getPreviewTarget = (): TPreviewTarget | null => target;

export const subscribePreview = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
