/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3 part 2: stub, filled in for lb.5.
import type { RootStore } from "@/store/root.store";
import { idleSyncModule } from "./sync-module";
import type { TSyncModule } from "./sync-module";

export const createIntakeSync = (_rootStore: RootStore): TSyncModule => idleSyncModule();
