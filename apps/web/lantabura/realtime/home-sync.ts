/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2: Home. The logic is in home-core.ts, the widget and service behind it in home-deps.ts.
import type { RootStore } from "@/store/root.store";
import { createHomeSyncCore } from "./home-core";
import type { THomeSyncDeps } from "./home-core";
import { createHomeDeps } from "./home-deps";
import type { TSyncModule } from "./sync-module";

/** @param deps replaces parts of the widget and service access, for tests */
export const createHomeSync = (rootStore: RootStore, deps: Partial<THomeSyncDeps> = {}): TSyncModule =>
  createHomeSyncCore({ ...createHomeDeps(rootStore), ...deps });
