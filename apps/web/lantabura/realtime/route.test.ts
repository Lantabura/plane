/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { parseRoute } from "./route";

describe("parseRoute", () => {
  it("recognises the board pages", () => {
    expect(parseRoute("/acme/projects/p1/issues/")).toEqual({ kind: "board", scope: "project", projectId: "p1" });
    expect(parseRoute("/acme/projects/p1/cycles/c1")).toEqual({
      kind: "board",
      scope: "cycle",
      projectId: "p1",
      scopeId: "c1",
    });
    expect(parseRoute("/acme/projects/p1/modules/m1/")).toMatchObject({ scope: "module", scopeId: "m1" });
    expect(parseRoute("/base/acme/projects/p1/views/v1/")).toMatchObject({ scope: "view", scopeId: "v1" });
  });

  it("does not take other project pages for a board", () => {
    for (const path of [
      "/acme/projects/p1/cycles/",
      "/acme/projects/p1/archives/issues/",
      "/acme/settings/projects/p1/",
    ]) {
      expect(parseRoute(path)).toEqual({ kind: "other" });
    }
  });

  it("recognises the work item and notification pages", () => {
    expect(parseRoute("/acme/browse/PROJ-12/")).toEqual({ kind: "browse", workItem: "PROJ-12" });
    expect(parseRoute("/acme/notifications/")).toEqual({ kind: "notifications" });
  });

  it("recognises the Your Work tabs, the workspace views and the project view list", () => {
    expect(parseRoute("/acme/profile/u1/assigned/")).toEqual({ kind: "profile", userId: "u1", tab: "assigned" });
    expect(parseRoute("/base/acme/profile/u1/subscribed")).toEqual({
      kind: "profile",
      userId: "u1",
      tab: "subscribed",
    });
    expect(parseRoute("/acme/profile/u1/created/")).toMatchObject({ tab: "created" });
    expect(parseRoute("/acme/workspace-views/all-issues/")).toEqual({ kind: "workspace-view", viewId: "all-issues" });
    expect(parseRoute("/acme/workspace-views/3f2a")).toEqual({ kind: "workspace-view", viewId: "3f2a" });
    expect(parseRoute("/acme/workspace-views/")).toEqual({ kind: "workspace-views" });
    expect(parseRoute("/acme/projects/p1/views/")).toEqual({ kind: "project-views", projectId: "p1" });
  });

  it("leaves the profile overview, activity and settings alone", () => {
    for (const path of [
      "/acme/profile/u1/",
      "/acme/profile/u1/activity/",
      "/acme/profile/u1/other/",
      "/settings/profile/general/",
      "/acme/projects/p1/views/v1/extra/",
    ]) {
      expect(parseRoute(path)).toEqual({ kind: "other" });
    }
  });

  it("keeps a single project view a board", () => {
    expect(parseRoute("/acme/projects/p1/views/v1/")).toMatchObject({ kind: "board", scope: "view", scopeId: "v1" });
  });

  it("recognises Intake, the Pages list, a page and Home", () => {
    expect(parseRoute("/acme/projects/p1/intake/")).toEqual({ kind: "intake", projectId: "p1" });
    expect(parseRoute("/acme/projects/p1/pages")).toEqual({ kind: "pages", projectId: "p1" });
    expect(parseRoute("/acme/projects/p1/pages/g1/")).toEqual({ kind: "page", projectId: "p1", pageId: "g1" });
    expect(parseRoute("/acme/")).toEqual({ kind: "home" });
    expect(parseRoute("/acme")).toEqual({ kind: "home" });
  });
});
