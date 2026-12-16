/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3: pages outside the project board (Your Work, workspace views, the view lists). Stub, filled in lb.4.
import type { RootStore } from "@/store/root.store";
import type { TEntityEvent, TIssueEvent } from "./contract";

export type TPageSync = {
  /** @returns true when the event was handled here */
  onEntity: (event: TEntityEvent) => boolean;
  onIssue: (event: TIssueEvent) => void;
  /** After missed events. */
  catchUp: () => void;
  dispose: () => void;
};

export const createPageSync = (_rootStore: RootStore): TPageSync => ({
  onEntity: () => false,
  onIssue: () => {},
  catchUp: () => {},
  dispose: () => {},
});
