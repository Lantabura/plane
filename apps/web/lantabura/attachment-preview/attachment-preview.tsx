/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useSyncExternalStore } from "react";
import { observer } from "mobx-react";
import { Button } from "@makeplane/propel/components/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@makeplane/propel/components/dialog";
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import {
  ChevronLeftOutline,
  ChevronRightOutline,
  CloseOutline,
  DownloadOutline,
  NewTabOutline,
} from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { convertBytesToSize, getFileExtension, getFileURL } from "@plane/utils";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
// local imports
import { findIssueIdOfAttachment, getPreviewKind, wrapIndex } from "./kind";
import { PreviewBody } from "./preview-body";
import type { TPreviewTarget } from "./state";
import { closeAttachmentPreview, getPreviewTarget, openAttachmentPreview, subscribePreview } from "./state";
import { useAttachmentLinkClicks } from "./use-link-clicks";

// keys that belong to the element that has the focus
const OWN_ARROW_KEYS_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "VIDEO", "AUDIO"]);

type TAttachmentWithType = { attributes: { name: string; size: number; type?: string } };

const PreviewDialog = observer(function PreviewDialog({ target }: { target: TPreviewTarget }) {
  const { t } = useTranslation();
  const { attachmentId, serviceType } = target;
  const {
    attachment: { attachments, getAttachmentById, getAttachmentsByIssueId },
  } = useIssueDetail(serviceType);
  // derived values
  const attachment = getAttachmentById(attachmentId);
  // The attachment does not reliably name its work item (v1.5.1): the list endpoint sends `issue`, the work item
  // detail (`expand=issue_attachments`) sends neither `issue` nor `issue_id`. The store's id lists always know it.
  const issueId = findIssueIdOfAttachment(attachments, attachmentId) ?? target.issueId;
  const attachmentIds = (issueId && getAttachmentsByIssueId(issueId)) || [];
  const index = attachmentIds.indexOf(attachmentId);
  const total = attachmentIds.length;

  const go = (delta: number) => {
    const next = wrapIndex(index, delta, total);
    if (next < 0 || next === index) return;
    openAttachmentPreview({ ...target, attachmentId: attachmentIds[next] });
  };

  // a deleted attachment (here or by someone else) leaves nothing to show
  useEffect(() => {
    if (!attachment) closeAttachmentPreview();
  }, [attachment]);

  // Esc and the arrow keys. In the capture phase of the window, so the peek view behind (it closes on Esc through
  // a listener on `document`) never sees the Esc that closes the lightbox.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAttachmentPreview();
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const active = event.target instanceof Element ? event.target : null;
      if (active && (OWN_ARROW_KEYS_TAGS.has(active.tagName) || active.hasAttribute("contenteditable"))) return;
      event.preventDefault();
      go(event.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!attachment) return null;

  const { name, size } = attachment.attributes;
  const mimeType = (attachment as TAttachmentWithType).attributes.type;
  const url = getFileURL(attachment.asset_url);
  const kind = getPreviewKind(name, mimeType);
  const sizeLabel = convertBytesToSize(size);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeAttachmentPreview();
      }}
    >
      <DialogContent size="full" density="compact">
        <div className="flex h-full min-h-0 flex-col" data-attachment-preview={kind}>
          <div className="flex items-center gap-2 border-b border-subtle px-4 py-2">
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="min-w-0 [&_h2]:truncate [&_h2]:text-body-sm-medium">
                <DialogTitle>{name}</DialogTitle>
              </div>
              <span className="text-caption-sm-regular text-tertiary">
                {sizeLabel}
                {total > 1 && index >= 0 && ` · ${index + 1} / ${total}`}
              </span>
            </div>
            {total > 1 && (
              <>
                <IconButton
                  variant="ghost"
                  size="sm"
                  aria-label={t("lantabura.attachment_preview.previous")}
                  icon={<Icon icon={ChevronLeftOutline} />}
                  onClick={() => go(-1)}
                />
                <IconButton
                  variant="ghost"
                  size="sm"
                  aria-label={t("lantabura.attachment_preview.next")}
                  icon={<Icon icon={ChevronRightOutline} />}
                  onClick={() => go(1)}
                />
              </>
            )}
            {url && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  label={t("lantabura.attachment_preview.download")}
                  icon={<Icon icon={DownloadOutline} />}
                  nativeButton={false}
                  // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the Button fills the label in
                  render={<a href={url} download={name} />}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  label={t("open_in_new_tab")}
                  icon={<Icon icon={NewTabOutline} />}
                  nativeButton={false}
                  // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the Button fills the label in
                  render={<a href={url} target="_blank" rel="noopener noreferrer" />}
                />
              </>
            )}
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={t("lantabura.attachment_preview.close")}
              icon={<Icon icon={CloseOutline} />}
              render={<DialogClose />}
            />
          </div>
          <div className="min-h-0 flex-1">
            <PreviewBody
              key={attachmentId}
              kind={kind}
              url={url}
              name={name}
              extension={getFileExtension(name)}
              sizeLabel={sizeLabel}
              mimeType={mimeType}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
});

/**
 * Mounted once in the workspace layout. Renders the lightbox while an attachment is open, and opens it for links to
 * attachments in comments and descriptions.
 */
export function AttachmentPreviewHost() {
  useAttachmentLinkClicks();
  const target = useSyncExternalStore(subscribePreview, getPreviewTarget, () => null);
  if (!target) return null;
  return <PreviewDialog target={target} />;
}
