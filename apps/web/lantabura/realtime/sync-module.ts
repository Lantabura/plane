/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The shape engine.ts expects from a sync module of R3 part 2 (Intake, Pages, Home).
import type { TEntityEvent, TIssueEvent } from "./contract";

export type TSyncModule = {
  /** @returns true when the event was handled here */
  onEntity: (event: TEntityEvent) => boolean;
  onIssue: (event: TIssueEvent) => void;
  /** After missed events. */
  catchUp: () => void;
  dispose: () => void;
};

/** A module that does nothing, for a stub or a route without the store it needs. */
export const idleSyncModule = (): TSyncModule => ({
  onEntity: () => false,
  onIssue: () => undefined,
  catchUp: () => undefined,
  dispose: () => undefined,
});
