/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Whether a file is being dragged over the work item, shared by the description and the attachments so both
// show their overlay as soon as the drag starts. Listens on the window while a component uses it.

import { useSyncExternalStore } from "react";
import { classifyDragItems, hasFiles } from "./files";
import type { TDragKind } from "./files";

export type TFileDragState = {
  active: boolean;
  kind: TDragKind;
  /** Element under the pointer. */
  over: Element | null;
};

const IDLE: TFileDragState = { active: false, kind: "unknown", over: null };

let state = IDLE;
const listeners = new Set<() => void>();
// elements entered and not yet left: dragenter and dragleave pair up, and the drag is over when none is left
const entered = new Set<Node>();
// a drag that started in this page (an image of the editor, a link) is not a file coming in
let startedHere = false;

const publish = (next: TFileDragState) => {
  if (next.active === state.active && next.kind === state.kind && next.over === state.over) return;
  state = next;
  listeners.forEach((listener) => listener());
};

const reset = () => {
  entered.clear();
  startedHere = false;
  publish(IDLE);
};

const asElement = (target: EventTarget | null): Element | null => (target instanceof Element ? target : null);

function enter(event: DragEvent) {
  if (startedHere || !hasFiles(event.dataTransfer?.types)) return;
  if (event.target instanceof Node) entered.add(event.target);
  publish({ active: true, kind: classifyDragItems(event.dataTransfer?.items), over: asElement(event.target) });
}

function over(event: DragEvent) {
  if (!state.active) {
    // the drag began before this component was mounted, or an enter was missed
    enter(event);
    return;
  }
  publish({ ...state, over: asElement(event.target) });
}

function leave(event: DragEvent) {
  if (!state.active) return;
  if (event.target instanceof Node) entered.delete(event.target);
  // an element removed while it was entered never fires dragleave
  entered.forEach((node) => {
    if (!node.isConnected) entered.delete(node);
  });
  if (entered.size === 0) reset();
}

const onKeyDown = (event: KeyboardEvent) => {
  if (event.key !== "Escape" || !state.active) return;
  // the Esc only cancels the drag: the peek view behind (it closes on Esc) must not see it
  event.preventDefault();
  event.stopImmediatePropagation();
  reset();
};

const onDragStart = () => {
  startedHere = true;
};

// This listener runs first (window, capture phase), and when the browser itself dispatches a drop, the microtasks
// run between listeners: a synchronous reset re-rendered React before the drop reached the targets, which removed
// the attachments stand-in zone and shrank the description, so the drop was lost. Reset once the drop is handled.
let dropTimer: ReturnType<typeof setTimeout> | undefined;
const onDrop = () => {
  clearTimeout(dropTimer);
  dropTimer = setTimeout(reset, 0);
};

const EVENTS: [string, EventListener][] = [
  ["dragstart", onDragStart],
  ["dragenter", enter as EventListener],
  ["dragover", over as EventListener],
  ["dragleave", leave as EventListener],
  ["drop", onDrop],
  ["dragend", reset],
  ["keydown", onKeyDown as EventListener],
];

/** Exported for the tests; components use `useFileDrag`. */
export function subscribeFileDrag(listener: () => void) {
  if (listeners.size === 0) EVENTS.forEach(([name, handler]) => window.addEventListener(name, handler, true));
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      EVENTS.forEach(([name, handler]) => window.removeEventListener(name, handler, true));
      reset();
    }
  };
}

export const getFileDragState = (): TFileDragState => state;

export function useFileDrag(): TFileDragState {
  return useSyncExternalStore(subscribeFileDrag, getFileDragState, () => IDLE);
}

/** True while the pointer is over `container` or something inside it. */
export const isPointerIn = (container: Element | null, drag: TFileDragState): boolean =>
  container !== null && drag.over !== null && container.contains(drag.over);
