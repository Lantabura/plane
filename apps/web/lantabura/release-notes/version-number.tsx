/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@plane/i18n";
import { PLANE_VERSION } from "./plane-version";
import { fullVersion } from "./release-notes";

/** Upstream's version line, with the release of the fork: "Versi: v1.5.3-lb.9". */
export function PlaneVersionNumber() {
  const { t } = useTranslation();
  return (
    <span>
      {t("version")}: {fullVersion(PLANE_VERSION)}
    </span>
  );
}
