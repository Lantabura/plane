/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useSyncExternalStore } from "react";
import { HelpOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { seenState } from "./seen";

/** Another tab may have opened the window: its write arrives as a `storage` event. */
function subscribe(listener: () => void) {
  const unsubscribe = seenState.subscribe(listener);
  window.addEventListener("storage", listener);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", listener);
  };
}

const useHasUnseen = () =>
  useSyncExternalStore(
    subscribe,
    () => seenState.hasUnseen(),
    () => false
  );

/** Accessible name of the "?" button: its label, and that there are unread release notes. */
export function useHelpLabel() {
  const { t } = useTranslation();
  const hasUnseen = useHasUnseen();
  return useCallback(
    (label: string) => (hasUnseen ? t("lantabura.release_notes.unread_hint", { label }) : label),
    [hasUnseen, t]
  );
}

/** The "?" icon, with a dot until the window was opened for the newest release. */
export function HelpIcon() {
  const hasUnseen = useHasUnseen();
  return (
    <span className="relative flex">
      <HelpOutline className="size-4.5" />
      {hasUnseen && (
        <span
          data-lantabura-release-notes-dot
          aria-hidden="true"
          className="absolute top-0 right-0 size-2 rounded-full bg-accent-primary"
        />
      )}
    </span>
  );
}
