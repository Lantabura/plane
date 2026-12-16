/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// R3: the sidebar project list follows the server, and the user who is removed from a project is told and
// taken out of it. An `entity` event with `e: "project"` means a project of the workspace changed or this
// user's own membership did; the whole list is fetched again, only when this tab has loaded it.
import type { RootStore } from "@/store/root.store";
import type { TEntityEvent } from "./contract";
import { reconcileIds } from "./decisions";
import { findLostProjects, projectsListPath, shouldRedirect } from "./project-decisions";
import type { TProjectLike } from "./project-decisions";
import { createProjectDeps } from "./project-deps";
import type { TProjectSyncDeps } from "./project-deps";
import { createRefetchQueue } from "./project-fetch-queue";

export type TProjectSync = {
  /** @returns true when the event was handled here */
  onEntity: (event: TEntityEvent) => boolean;
  /** After missed events. */
  catchUp: () => void;
  dispose: () => void;
};

export const createProjectSync = (
  rootStore: RootStore,
  deps: TProjectSyncDeps = createProjectDeps(rootStore)
): TProjectSync => {
  const refresh = async () => {
    const workspace = deps.getWorkspace();
    const list = deps.loadedList();
    if (!workspace || !list) return;

    const joinedBefore = deps.joinedProjects(workspace.id);
    const idsBefore = deps.projectIds(workspace.id);
    const response = await deps.fetchList(workspace.slug, list);
    // the user moved to another workspace while the request ran
    if (deps.getWorkspace()?.id !== workspace.id) return;

    const server = new Map<string, TProjectLike>(response.map((project) => [project.id, project]));
    // before anything is dropped: a project this tab removed itself (leaving it) is not in the store here
    const lost = findLostProjects(joinedBefore, server, deps.hasProject);
    // the store only merges. What was deleted elsewhere is dropped; projects added meanwhile by this tab stay.
    const { removed } = reconcileIds(idsBefore, deps.projectIds(workspace.id), [...server.keys()]);
    if (removed.length > 0) deps.removeProjects(workspace.slug, removed);
    if (lost.length === 0) return;

    const peeked = deps.getPeekProjectId();
    if (peeked && lost.some((project) => project.id === peeked)) deps.closePeek();
    // first the redirect, so the page of the lost project does not ask for what it may no longer see
    if (shouldRedirect(deps.getPathname(), lost)) deps.navigate(projectsListPath(workspace.slug));
    for (const project of lost) deps.notifyLost(project);
  };

  const queue = createRefetchQueue({ run: refresh, debounceMs: deps.debounceMs, retryMs: deps.retryMs });

  return {
    onEntity: (event) => {
      if (event.e !== "project") return false;
      if (event.w === deps.getWorkspace()?.id) queue.request();
      return true;
    },
    catchUp: queue.request,
    dispose: queue.dispose,
  };
};
