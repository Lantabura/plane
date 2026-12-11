/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TLanguage } from "@plane/i18n";

/**
 * Lantabura (R-ID): "en" is the backend default for every profile, so it cannot
 * tell an explicit choice apart from "never chosen". Show it as Indonesian.
 */
export const toDisplayLanguage = (language: string): TLanguage => (language === "en" ? "id" : language) as TLanguage;
