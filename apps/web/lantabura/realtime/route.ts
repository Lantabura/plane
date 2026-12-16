/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TBoardScope = "project" | "cycle" | "module" | "view";

export type TProfileTab = "assigned" | "created" | "subscribed";

export type TRealtimeRoute =
  | { kind: "board"; scope: TBoardScope; projectId: string; scopeId?: string }
  | { kind: "profile"; userId: string; tab: TProfileTab }
  | { kind: "workspace-view"; viewId: string }
  | { kind: "workspace-views" }
  | { kind: "project-views"; projectId: string }
  | { kind: "browse"; workItem: string }
  | { kind: "notifications" }
  | { kind: "other" };

// not anchored at the start, so a base path in front of the workspace slug is fine
const BOARD = /\/projects\/([^/]+)\/(?:(issues)|(cycles|modules|views)\/([^/]+))\/?$/;
const BROWSE = /\/browse\/([^/]+)\/?$/;
const NOTIFICATIONS = /\/notifications\/?$/;
const PROFILE = /\/profile\/([^/]+)\/(assigned|created|subscribed)\/?$/;
const WORKSPACE_VIEW = /\/workspace-views\/([^/]+)\/?$/;
const WORKSPACE_VIEWS = /\/workspace-views\/?$/;
// `/views/<id>` is a board of its own (see BOARD)
const PROJECT_VIEWS = /\/projects\/([^/]+)\/views\/?$/;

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
  const profile = PROFILE.exec(pathname);
  if (profile) return { kind: "profile", userId: profile[1], tab: profile[2] as TProfileTab };
  const workspaceView = WORKSPACE_VIEW.exec(pathname);
  if (workspaceView) return { kind: "workspace-view", viewId: workspaceView[1] };
  if (WORKSPACE_VIEWS.test(pathname)) return { kind: "workspace-views" };
  const projectViews = PROJECT_VIEWS.exec(pathname);
  if (projectViews) return { kind: "project-views", projectId: projectViews[1] };
  return { kind: "other" };
};
