/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { AttachmentPreviewHost } from "../attachment-preview";
import { useRealtime } from "./use-realtime";

/**
 * Mounted once in the workspace layout, so notifications update on every page. It also hosts the attachment
 * lightbox (`lantabura/attachment-preview`): the one fork component the layout mounts, so a second upstream edit
 * is not needed.
 */
export function RealtimeProvider() {
  useRealtime();
  return <AttachmentPreviewHost />;
}
