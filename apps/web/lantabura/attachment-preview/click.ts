/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { MouseEvent } from "react";
import type { TPreviewTarget } from "./state";
import { openAttachmentPreview } from "./state";

type TClick = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "preventDefault">;

/**
 * Click handler for a link to an attachment: a plain click opens the lightbox, a click with a modifier key or
 * the middle button keeps the browser's own behaviour (the link still downloads the file).
 */
export const previewOnClick = (target: TPreviewTarget) => (event: TClick) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openAttachmentPreview(target);
};
