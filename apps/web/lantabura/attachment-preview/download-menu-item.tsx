/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Icon } from "@makeplane/propel/components/icon";
import { MenuItem } from "@makeplane/propel/components/menu";
import { DownloadOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";

/** The "Download" entry of an attachment's "⋯" menu. The API's download header makes the link save the file. */
export function AttachmentDownloadMenuItem({ url, name }: { url: string | undefined; name: string }) {
  const { t } = useTranslation();
  if (!url) return null;
  return (
    <MenuItem
      icon={<Icon icon={DownloadOutline} />}
      label={t("lantabura.attachment_preview.download")}
      // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the MenuItem fills the label in
      render={<a href={url} download={name} />}
    />
  );
}
