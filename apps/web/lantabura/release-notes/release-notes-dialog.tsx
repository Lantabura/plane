/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogCloseGroup,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { CloseOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { RELEASE_NOTES } from "./notes";
import type { ReleaseNote } from "./notes";
import { formatDate } from "./release-notes";
import { seenState } from "./seen";

type Props = {
  isOpen: boolean;
  handleClose: () => void;
};

const GROUPS = ["added", "improved", "fixed"] as const;

/** One release. The notes are Indonesian in every interface language, hence `lang`. */
function Release({ note }: { note: ReleaseNote }) {
  const { t } = useTranslation();
  const headingId = `lantabura-release-${note.number}`;
  return (
    <article
      data-lantabura-release-note={note.version}
      aria-labelledby={headingId}
      className="space-y-3 py-5 first:pt-0"
    >
      <div className="space-y-1">
        <h3 id={headingId} className="text-body-md-semibold text-primary">
          {t("lantabura.release_notes.release", { number: note.number })}
          <span className="text-body-sm-regular text-tertiary">
            {" · "}
            <time dateTime={note.date} lang="id">
              {formatDate(note.date)}
            </time>
          </span>
        </h3>
        <p lang="id" className="text-body-sm-regular text-secondary">
          {note.summary}
        </p>
      </div>
      {GROUPS.map((group) => {
        const points = note[group];
        if (!points?.length) return null;
        return (
          <div key={group} className="space-y-1">
            <h4 className="text-body-xs-semibold text-secondary">{t(`lantabura.release_notes.${group}`)}</h4>
            <ul lang="id" className="list-disc space-y-1 ps-5 text-body-sm-regular text-primary">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </article>
  );
}

/** The fork's own release notes. Same props as upstream's ProductUpdatesModal, which it replaces. */
export function ReleaseNotesDialog({ isOpen, handleClose }: Props) {
  const { t } = useTranslation();

  useEffect(() => {
    if (isOpen) seenState.markSeen();
  }, [isOpen]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent size="sm" data-lantabura-release-notes>
        <DialogCloseGroup>
          <IconButton
            variant="ghost"
            size="xs"
            icon={<Icon icon={CloseOutline} />}
            aria-label={t("lantabura.release_notes.close")}
            render={<DialogClose />}
          />
        </DialogCloseGroup>
        <DialogMain>
          <DialogHeader>
            <DialogHeading>
              <DialogTitle>{t("whats_new")}</DialogTitle>
            </DialogHeading>
          </DialogHeader>
          <DialogBody tabIndex={0} role="region" aria-label={t("whats_new")}>
            <div className="divide-y divide-subtle">
              {RELEASE_NOTES.map((note) => (
                <Release key={note.version} note={note} />
              ))}
            </div>
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
