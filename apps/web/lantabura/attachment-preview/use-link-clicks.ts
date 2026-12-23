/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { setToast } from "@plane/blocks/toast";
import { API_BASE_URL } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
// local imports
import type { TAttachmentLink } from "./link";
import { isPlainLeftClick, openLinkedAttachment, parseAttachmentLink } from "./link";
import { openAttachmentPreview } from "./state";

type TLinkHit = { href: string; link: TAttachmentLink };

/** The attachment link inside an editor (editable or read-only) that a plain left click hits. */
const hitOf = (event: MouseEvent): TLinkHit | null => {
  if (!isPlainLeftClick(event) || !(event.target instanceof Element)) return null;
  const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!anchor?.closest(".ProseMirror")) return null;
  const link = parseAttachmentLink(anchor.href, window.location.origin, API_BASE_URL);
  return link && { href: anchor.href, link };
};

/**
 * A plain click on a link to an attachment in a comment or description opens the lightbox. ProseMirror opens links
 * by itself on mouseup, after a mousedown it has seen, so that mousedown is stopped on the window before it gets
 * there. The browser still places the caret. Enter on a focused link arrives as a click too.
 */
export function useAttachmentLinkClicks(): void {
  const { t } = useTranslation();
  const { attachment: store } = useIssueDetail();

  useEffect(() => {
    // a second click while the first one still loads would show its toast twice
    const loading = new Set<string>();

    const onMouseDown = (event: MouseEvent) => {
      if (hitOf(event)) event.stopPropagation();
    };

    const onClick = (event: MouseEvent) => {
      const hit = hitOf(event);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      const { workspaceSlug, projectId, issueId, attachmentId } = hit.link;
      if (loading.has(attachmentId)) return;
      loading.add(attachmentId);
      void openLinkedAttachment({
        isLoaded: () => !!store.getAttachmentById(attachmentId),
        fetchAttachments: () => store.fetchAttachments(workspaceSlug, projectId, issueId),
        openPreview: () => openAttachmentPreview({ issueId, attachmentId }),
        onDeleted: () =>
          setToast({
            type: "warning",
            title: t("lantabura.drop_zone.attachment_deleted_title"),
            message: t("lantabura.drop_zone.attachment_deleted"),
          }),
        onUnavailable: () => window.open(hit.href, "_blank", "noopener,noreferrer"),
      }).finally(() => loading.delete(attachmentId));
    };

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [store, t]);
}
