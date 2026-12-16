/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3: the sidebar project list and the UX when this user is removed from a project. Stub, filled in lb.4.
import type { RootStore } from "@/store/root.store";
import type { TEntityEvent } from "./contract";

export type TProjectSync = {
  /** @returns true when the event was handled here */
  onEntity: (event: TEntityEvent) => boolean;
  /** After missed events. */
  catchUp: () => void;
  dispose: () => void;
};

export const createProjectSync = (_rootStore: RootStore): TProjectSync => ({
  onEntity: () => false,
  catchUp: () => {},
  dispose: () => {},
});
