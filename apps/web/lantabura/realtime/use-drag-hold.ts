/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { setManualDrag } from "./manual-drag";

/** Call from a block that tracks its own drag: remote changes to `id` wait until `isDragging` is false. */
export const useHoldWhileDragging = (id: string, isDragging: boolean) => {
  useEffect(() => {
    if (!isDragging) return;
    setManualDrag(id, true);
    return () => setManualDrag(id, false);
  }, [id, isDragging]);
};
