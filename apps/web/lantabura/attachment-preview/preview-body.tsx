/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import { Button } from "@makeplane/propel/components/button";
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import {
  MinusOutline,
  AddOutline,
  DownloadOutline,
  RefreshOutline,
  ArrowCollapseOutline,
} from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
// components
import { getFileIcon } from "@/components/icons";
// local imports
import type { TPreviewKind } from "./kind";
import { getPreviewMime, imageNeedsBlob, stepZoom } from "./kind";
import { useAttachmentSource } from "./use-attachment-source";

type TFile = {
  /** The URL the API answers for the attachment (a redirect to the bucket). */
  url: string | undefined;
  name: string;
  extension: string;
  sizeLabel: string;
  mimeType?: string;
};

type TBodyProps = TFile & { kind: TPreviewKind };

function Loading() {
  const { t } = useTranslation();
  return (
    <div className="grid h-full place-items-center text-tertiary" role="status">
      <span className="flex items-center gap-2 text-body-xs-regular">
        <RefreshOutline className="size-4 animate-spin" />
        {t("lantabura.attachment_preview.loading")}
      </span>
    </div>
  );
}

/** Shown for a kind the browser cannot show, and when a file fails to load (then with the reason). */
function NotAvailable({ file, reason }: { file: TFile; reason?: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid h-full place-items-center p-6" data-attachment-preview-state="unavailable">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="grid size-16 place-items-center rounded-lg bg-layer-1">{getFileIcon(file.extension, 40)}</div>
        <div className="flex flex-col gap-0.5">
          <p className="text-body-sm-medium break-all text-primary">{file.name}</p>
          <p className="text-caption-sm-regular text-tertiary">{file.sizeLabel}</p>
        </div>
        <p className="text-body-xs-regular text-secondary">{t("lantabura.attachment_preview.not_available")}</p>
        {reason && (
          <p className="text-caption-sm-regular text-tertiary">
            {t("lantabura.attachment_preview.load_failed", { reason })}
          </p>
        )}
        {file.url && (
          <Button
            variant="secondary"
            size="sm"
            stretch="auto"
            label={t("lantabura.attachment_preview.download")}
            icon={<Icon icon={DownloadOutline} />}
            nativeButton={false}
            // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the Button fills the label in
            render={<a href={file.url} download={file.name} />}
          />
        )}
      </div>
    </div>
  );
}

function ImageViewer({ file }: { file: TFile }) {
  const { t } = useTranslation();
  const mime = getPreviewMime(file.name, file.mimeType);
  const source = useAttachmentSource(file.url, imageNeedsBlob(file.name, file.mimeType) ? "blob" : "none", mime);
  // null: fitted to the window; a number: the scale of the natural size
  const [zoom, setZoom] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);

  if (source.status === "error") return <NotAvailable file={file} reason={source.reason} />;
  if (failed) return <NotAvailable file={file} />;

  const stepFrom = (direction: 1 | -1) => {
    const image = imageRef.current;
    const natural = image?.naturalWidth || image?.clientWidth || 1;
    const current = zoom ?? (image ? image.clientWidth / natural : 1);
    setZoom(stepZoom(current, direction));
  };
  const naturalWidth = imageRef.current?.naturalWidth || imageRef.current?.clientWidth || 0;
  const shownScale = zoom ?? (imageRef.current && naturalWidth ? imageRef.current.clientWidth / naturalWidth : 1);

  return (
    <div className="relative h-full" data-attachment-preview-state="image">
      <div className="absolute inset-0 overflow-auto">
        <div
          className="flex items-center justify-center p-4"
          style={
            zoom === null
              ? { height: "100%", width: "100%" }
              : { minHeight: "100%", minWidth: "100%", width: "max-content" }
          }
        >
          {source.status === "ready" && source.url && (
            <img
              ref={imageRef}
              src={source.url}
              alt={file.name}
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className={zoom === null ? "max-h-full max-w-full object-contain" : "max-w-none"}
              style={zoom === null ? undefined : { width: naturalWidth * zoom, height: "auto" }}
            />
          )}
        </div>
      </div>
      {(source.status === "loading" || (source.status === "ready" && !loaded)) && (
        <div className="pointer-events-none absolute inset-0">
          <Loading />
        </div>
      )}
      {loaded && (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-subtle bg-surface-1 p-1 shadow-raised-200">
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t("lantabura.attachment_preview.zoom_out")}
            icon={<Icon icon={MinusOutline} />}
            onClick={() => stepFrom(-1)}
          />
          <span className="min-w-12 text-center text-caption-sm-regular text-secondary tabular-nums">
            {Math.round(shownScale * 100)}%
          </span>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t("lantabura.attachment_preview.zoom_in")}
            icon={<Icon icon={AddOutline} />}
            onClick={() => stepFrom(1)}
          />
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t("lantabura.attachment_preview.zoom_fit")}
            icon={<Icon icon={ArrowCollapseOutline} />}
            onClick={() => setZoom(null)}
          />
        </div>
      )}
    </div>
  );
}

function BlobViewer({ file, kind }: { file: TFile; kind: "pdf" | "video" | "audio" }) {
  const mime = kind === "pdf" ? "application/pdf" : getPreviewMime(file.name, file.mimeType);
  const source = useAttachmentSource(file.url, "blob", mime);

  if (source.status === "loading") return <Loading />;
  if (source.status === "error") return <NotAvailable file={file} reason={source.reason} />;
  if (kind === "pdf")
    return (
      // oxlint-disable-next-line react/iframe-missing-sandbox -- the browser's PDF viewer does not run in a sandboxed frame; the PDF is a Blob of our own fetch
      <iframe
        src={source.url}
        title={file.name}
        className="h-full w-full border-0 bg-surface-1"
        data-attachment-preview-state="pdf"
      />
    );
  if (kind === "video")
    return (
      <div className="grid h-full place-items-center bg-black/90 p-2" data-attachment-preview-state="video">
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- attachments come without caption tracks */}
        <video src={source.url} controls className="max-h-full max-w-full" />
      </div>
    );
  return (
    <div className="grid h-full place-items-center p-6" data-attachment-preview-state="audio">
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- attachments come without caption tracks */}
      <audio src={source.url} controls className="w-full max-w-lg" />
    </div>
  );
}

function TextViewer({ file }: { file: TFile }) {
  const source = useAttachmentSource(file.url, "text", "text/plain");

  if (source.status === "loading") return <Loading />;
  if (source.status === "error") return <NotAvailable file={file} reason={source.reason} />;
  return (
    <pre
      className="font-mono h-full overflow-auto p-4 text-body-xs-regular break-words whitespace-pre-wrap text-primary"
      data-attachment-preview-state="text"
      tabIndex={0}
    >
      {source.text}
    </pre>
  );
}

/** The part of the lightbox under the toolbar. Mount it with `key={attachmentId}`. */
export function PreviewBody({ kind, ...file }: TBodyProps) {
  switch (kind) {
    case "image":
      return <ImageViewer file={file} />;
    case "pdf":
    case "video":
    case "audio":
      return <BlobViewer file={file} kind={kind} />;
    case "text":
      return <TextViewer file={file} />;
    default:
      return <NotAvailable file={file} />;
  }
}
