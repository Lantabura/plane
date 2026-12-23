/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useState } from "react";
import { observer } from "mobx-react";
import { PagesOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
// ui
import { Icon } from "@makeplane/propel/components/icon";
import { Menu, MenuContent, MenuFooter, MenuItem, MenuSeparator, MenuTrigger } from "@makeplane/propel/components/menu";
import { Tooltip } from "@makeplane/propel/components/tooltip";
import { IconButton } from "@makeplane/propel/elements/icon-button";
// components
// lantabura: our own release notes and version
import { HelpIcon, PlaneVersionNumber, ReleaseNotesDialog, useHelpLabel } from "@/lantabura/release-notes";
// hooks
import { usePowerK } from "@/hooks/store/use-power-k";

export const HelpMenuRoot = observer(function HelpMenuRoot() {
  // store hooks
  const { t } = useTranslation();
  const { toggleShortcutsListModal } = usePowerK();
  const helpLabel = useHelpLabel(); // lantabura: names the unread release notes
  // states
  const [isProductUpdatesModalOpen, setProductUpdatesModalOpen] = useState(false);

  return (
    <>
      {/* lantabura: replaces ProductUpdatesModal */}
      <ReleaseNotesDialog isOpen={isProductUpdatesModalOpen} handleClose={() => setProductUpdatesModalOpen(false)} />

      <Menu>
        <Tooltip label={t("power_k.group_titles.help")} side="bottom">
          <MenuTrigger
            render={
              <IconButton
                variant="ghost"
                size="md"
                aria-label={helpLabel(t("power_k.group_titles.help"))}
                render={<button type="button" className="data-popup-open:bg-layer-transparent-active" />}
              >
                {/* lantabura: the icon with a dot for unread release notes */}
                <HelpIcon />
              </IconButton>
            }
          />
        </Tooltip>
        <MenuContent
          side="bottom"
          align="end"
          footer={
            <MenuFooter>
              <PlaneVersionNumber />
            </MenuFooter>
          }
        >
          <MenuItem
            icon={<Icon icon={PagesOutline} tint="secondary" />}
            label={t("documentation")}
            onClick={() => window.open("https://go.plane.so/p-docs", "_blank")}
          />
          {/* lantabura: no Contact sales here and no Forum at the end */}
          <MenuSeparator />
          <MenuItem label={t("keyboard_shortcuts")} onClick={() => toggleShortcutsListModal(true)} />
          <MenuItem label={t("whats_new")} onClick={() => setProductUpdatesModalOpen(true)} />
        </MenuContent>
      </Menu>
    </>
  );
});
