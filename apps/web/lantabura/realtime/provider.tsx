/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRealtime } from "./use-realtime";

/** Mounted once in the workspace layout, so notifications update on every page. */
export function RealtimeProvider() {
  useRealtime();
  return null;
}
