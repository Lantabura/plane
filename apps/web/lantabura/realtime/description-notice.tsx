/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext, useEffect, useRef } from "react";
import { observer } from "mobx-react";
import { Button } from "@makeplane/propel/components/button";
import type { EditorRefApi } from "@plane/editor";
import { useTranslation } from "@plane/i18n";
import type { TNameDescriptionLoader } from "@plane/types";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { StoreContext } from "@/lib/store-context";
// local imports
import { applyDescription, pendingDescriptions, registerDescriptionEditor, setPendingDescription } from "./description";

// DescriptionInput reports "submitted" even if more was typed while the save was running
const SETTLE_MS = 2_000;

type Props = {
  issueId: string;
  editorRef: React.RefObject<EditorRefApi | null>;
  isSubmitting: TNameDescriptionLoader;
};

/**
 * Sits next to a work item's DescriptionInput: tells the realtime sync whether the editor may be
 * replaced, and shows the notice when it may not.
 */
export const RemoteDescriptionNotice = observer(function RemoteDescriptionNotice(props: Props) {
  const { issueId, editorRef, isSubmitting } = props;
  // refs
  const isSubmittingRef = useRef(false);
  const settledAt = useRef(0);
  // hooks
  const { t } = useTranslation();
  const { getUserDetails } = useMember();
  const { issues } = useContext(StoreContext).issue;
  // derived values
  const pending = pendingDescriptions.get(issueId);
  const storeHtml = issues.getIssueById(issueId)?.description_html;

  useEffect(() => {
    if (isSubmittingRef.current && isSubmitting !== "submitting") settledAt.current = Date.now();
    isSubmittingRef.current = isSubmitting === "submitting";
  }, [isSubmitting]);

  useEffect(
    () =>
      registerDescriptionEditor(issueId, {
        isBusy: () =>
          isSubmittingRef.current ||
          Date.now() - settledAt.current < SETTLE_MS ||
          !!document.getElementById(`editor-container-${issueId}`)?.contains(document.activeElement) ||
          editorRef.current?.isEditorReadyToDiscard() === false,
        getHtml: () => editorRef.current?.getDocument().html,
        replace: (html) => editorRef.current?.setEditorValue(html),
      }),
    [issueId, editorRef]
  );

  // my own save, or a fresh fetch of the work item, supersedes the notice
  useEffect(() => () => setPendingDescription(issueId, undefined), [issueId, storeHtml]);

  if (!pending) return null;

  const name = getUserDetails(pending.actorId ?? "")?.display_name || t("lantabura.realtime.someone");

  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-body-xs-regular text-tertiary">
      <span>{t("lantabura.realtime.description_changed_by", { name })}</span>
      <Button
        variant="ghost"
        size="sm"
        stretch="auto"
        label={t("lantabura.realtime.load_latest")}
        onClick={() => applyDescription(issues, issueId, pending.html)}
      />
    </div>
  );
});
