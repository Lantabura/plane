/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2: the Pages list and the open page. The logic is in pages-core.ts, the stores behind it in pages-deps.ts.
import type { RootStore } from "@/store/root.store";
import { createPagesSyncCore } from "./pages-core";
import type { TPagesSyncDeps } from "./pages-core";
import { createPagesDeps } from "./pages-deps";
import type { TSyncModule } from "./sync-module";

/** @param deps replaces parts of the store and service access, for tests */
export const createPagesSync = (rootStore: RootStore, deps: Partial<TPagesSyncDeps> = {}): TSyncModule =>
  createPagesSyncCore({ ...createPagesDeps(rootStore), ...deps });
