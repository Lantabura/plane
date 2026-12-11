/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TBoardScope = "project" | "cycle" | "module" | "view";

export type TRealtimeRoute =
  | { kind: "board"; scope: TBoardScope; projectId: string; scopeId?: string }
  | { kind: "browse"; workItem: string }
  | { kind: "notifications" }
  | { kind: "other" };

// not anchored at the start, so a base path in front of the workspace slug is fine
const BOARD = /\/projects\/([^/]+)\/(?:(issues)|(cycles|modules|views)\/([^/]+))\/?$/;
const BROWSE = /\/browse\/([^/]+)\/?$/;
const NOTIFICATIONS = /\/notifications\/?$/;

const SCOPES: Record<string, TBoardScope> = { cycles: "cycle", modules: "module", views: "view" };

export const parseRoute = (pathname: string): TRealtimeRoute => {
  const board = BOARD.exec(pathname);
  if (board) {
    const [, projectId, issues, collection, scopeId] = board;
    if (issues) return { kind: "board", scope: "project", projectId };
    return { kind: "board", scope: SCOPES[collection], projectId, scopeId };
  }
  const browse = BROWSE.exec(pathname);
  if (browse) return { kind: "browse", workItem: browse[1] };
  if (NOTIFICATIONS.test(pathname)) return { kind: "notifications" };
  return { kind: "other" };
};
