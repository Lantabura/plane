/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext, useEffect } from "react";
import { StoreContext } from "@/lib/store-context";
import { startRealtime } from "./engine";
import { useProjectHost } from "./use-project-host";

export const useRealtime = () => {
  const rootStore = useContext(StoreContext);
  useProjectHost();
  useEffect(() => startRealtime(rootStore), [rootStore]);
};
