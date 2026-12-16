/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3: pages outside the project board: Your Work, the open workspace view and the view lists.
// The logic is in page-core.ts, the stores behind it in page-lists.ts.
import type { RootStore } from "@/store/root.store";
import { createPageSyncCore } from "./page-core";
import type { TPageEnv, TPageSync } from "./page-core";
import { createPageEnv } from "./page-lists";

export type { TPageSync } from "./page-core";

/** @param deps replaces parts of the store and DOM access, for tests */
export const createPageSync = (rootStore: RootStore, deps: Partial<TPageEnv> = {}): TPageSync =>
  createPageSyncCore({ ...createPageEnv(rootStore), ...deps });
