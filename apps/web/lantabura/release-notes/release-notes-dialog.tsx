/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef } from "react";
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
import { isNearEnd } from "./paging";
import { ReleaseList } from "./release-list";
import type { ReleaseListHandle } from "./release-list";
import { seenState } from "./seen";

type Props = {
  isOpen: boolean;
  handleClose: () => void;
};

/** The fork's own release notes. Same props as upstream's ProductUpdatesModal, which it replaces. */
export function ReleaseNotesDialog({ isOpen, handleClose }: Props) {
  const { t } = useTranslation();
  const listRef = useRef<ReleaseListHandle>(null);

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
          <DialogBody
            tabIndex={0}
            role="region"
            aria-label={t("whats_new")}
            onScroll={(event) => {
              if (isNearEnd(event.currentTarget)) listRef.current?.showMore();
            }}
          >
            <ReleaseList ref={listRef} />
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
