/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { compareVersions, newestNote } from "./release-notes";

// Which release this browser has seen in the window, for the dot on the "?" icon.

export const SEEN_KEY = "lantabura:release-notes-seen";

type SeenStorage = Pick<Storage, "getItem" | "setItem">;

/** `getStorage` may throw: a browser that blocks site data throws on reading `window.localStorage` itself. */
export function createSeenState(getStorage: () => SeenStorage, newest = newestNote()?.version) {
  const listeners = new Set<() => void>();
  // Keeps the dot away until the next page load when nothing can be stored.
  let seenHere = false;

  const read = () => {
    try {
      return getStorage().getItem(SEEN_KEY);
    } catch {
      return null;
    }
  };

  return {
    hasUnseen(): boolean {
      if (!newest || seenHere) return false;
      const order = compareVersions(read() ?? "", newest);
      // Nothing or rubbish stored counts as not seen. A later release stays seen after a rollback.
      return order === undefined || order < 0;
    },
    markSeen(): void {
      if (!newest || !this.hasUnseen()) return;
      seenHere = true;
      try {
        getStorage().setItem(SEEN_KEY, newest);
      } catch {
        // Storage blocked or full: `seenHere` covers this page load.
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const seenState = createSeenState(() => window.localStorage);
