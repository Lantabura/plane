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
  | { kind: "intake"; projectId: string }
  | { kind: "pages"; projectId: string }
  | { kind: "page"; projectId: string; pageId: string }
  | { kind: "home" }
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
const INTAKE = /\/projects\/([^/]+)\/intake\/?$/;
const PAGES = /\/projects\/([^/]+)\/pages\/?$/;
const PAGE = /\/projects\/([^/]+)\/pages\/([^/]+)\/?$/;
// the workspace root: one path segment, the slug
const HOME = /^\/[^/]+\/?$/;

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
  const intake = INTAKE.exec(pathname);
  if (intake) return { kind: "intake", projectId: intake[1] };
  const pages = PAGES.exec(pathname);
  if (pages) return { kind: "pages", projectId: pages[1] };
  const page = PAGE.exec(pathname);
  if (page) return { kind: "page", projectId: page[1], pageId: page[2] };
  if (HOME.test(pathname)) return { kind: "home" };
  return { kind: "other" };
};
