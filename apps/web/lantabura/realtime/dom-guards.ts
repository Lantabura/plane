/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Things the user is in the middle of doing, which remote data must not disturb.
import { monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { isAnyManualDrag, isManuallyDragging, onManualDragEnd } from "./manual-drag";

// the title autosaves 1.5 s after the last key press
const TITLE_SETTLE_MS = 2_000;
const TITLE_INPUT_ID = "title-input";

export const watchTitleInput = () => {
  let blurredAt = 0;
  const handleFocusOut = (event: FocusEvent) => {
    if ((event.target as HTMLElement | null)?.id === TITLE_INPUT_ID) blurredAt = Date.now();
  };
  document.addEventListener("focusout", handleFocusOut, true);

  return {
    isBusy: () => document.activeElement?.id === TITLE_INPUT_ID || Date.now() - blurredAt < TITLE_SETTLE_MS,
    dispose: () => document.removeEventListener("focusout", handleFocusOut, true),
  };
};

/** Cards of the board layouts carry the work item id as drag data; Gantt bars report through `manual-drag`. */
export const watchDrag = (onDragEnd: () => void) => {
  const dragged = new Set<unknown>();
  const stopMonitor = monitorForElements({
    onDragStart: ({ source }) => dragged.add(source.data.id),
    onDrop: () => {
      dragged.clear();
      onDragEnd();
    },
  });
  const stopManual = onManualDragEnd(onDragEnd);

  return {
    isDragging: (issueId: string) => dragged.has(issueId) || isManuallyDragging(issueId),
    isAnyDragging: () => dragged.size > 0 || isAnyManualDrag(),
    dispose: () => {
      stopMonitor();
      stopManual();
    },
  };
};

export const isCommentBeingEdited = (commentId: string) =>
  !!document.getElementById(`editor-container-${commentId}`)?.querySelector('[contenteditable="true"]');
