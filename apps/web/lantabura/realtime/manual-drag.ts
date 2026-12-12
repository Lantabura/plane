/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Drags that pragmatic-drag-and-drop does not report, such as moving or resizing a bar in the Gantt chart
// (plain mouse events). A card in such a drag must not be changed by remote data until it is dropped.
const active = new Set<string>();
const listeners = new Set<() => void>();

export const setManualDrag = (id: string, isDragging: boolean) => {
  if (isDragging) active.add(id);
  else if (active.delete(id)) for (const listener of listeners) listener();
};

export const isManuallyDragging = (id: string) => active.has(id);

export const isAnyManualDrag = () => active.size > 0;

/** @returns a function that removes the listener */
export const onManualDragEnd = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
