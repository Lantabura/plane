/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// What the project sync does to the app, behind one type so the tests can replace all of it.
import { update } from "lodash-es";
import { runInAction } from "mobx";
import type { ProjectService } from "@/services/project";
import type { RootStore } from "@/store/root.store";
import { getProjectHost } from "./project-host";
import { snapshotJoined, workspaceIdOf } from "./project-decisions";
import type { TJoinedProject, TLostProject, TProjectLike } from "./project-decisions";

/** The list this tab has loaded: the store fetches the lite list for the sidebar, the full one for the Projects page. */
export type TProjectList = "partial" | "complete";

export type TProjectSyncDeps = {
  debounceMs?: number;
  retryMs?: number;
  getWorkspace: () => { slug: string; id: string } | undefined;
  loadedList: () => TProjectList | undefined;
  joinedProjects: (workspaceId: string) => Map<string, TJoinedProject>;
  projectIds: (workspaceId: string) => string[];
  hasProject: (projectId: string) => boolean;
  /** Fetches the list into the store, user permissions included. Throws on failure. */
  fetchList: (workspaceSlug: string, list: TProjectList) => Promise<readonly TProjectLike[]>;
  removeProjects: (workspaceSlug: string, projectIds: string[]) => void;
  /** Project detail: the full project (features, description, cover) into the store, without a loader. */
  fetchDetails?: (workspaceSlug: string, projectId: string) => Promise<void>;
  getPathname: () => string;
  getPeekProjectId: () => string | undefined;
  closePeek: () => void;
  notifyLost: (project: TLostProject) => void;
  navigate: (path: string) => void;
};

const NOTICE_KEYS = {
  removed: "project_realtime.removed_from_project",
  gone: "project_realtime.access_lost",
} as const;

const showToast = async (title: string) => {
  // loaded on demand: the toast module pulls in the UI kit
  const { setToast } = await import("@plane/blocks/toast");
  setToast({ type: "warning", title });
};

// loaded on demand, like the toast: the unit tests import this file without the app's path aliases
let projectService: ProjectService | undefined;
const getProjectService = async () => {
  if (!projectService) {
    const { ProjectService: Service } = await import("@/services/project");
    projectService = new Service();
  }
  return projectService;
};

export const createProjectDeps = (rootStore: RootStore): TProjectSyncDeps => {
  const store = rootStore.projectRoot.project;
  const workspaceProjects = (workspaceId: string) =>
    Object.values(store.projectMap).filter((project) => workspaceIdOf(project) === workspaceId);

  return {
    getWorkspace: () => {
      const slug = rootStore.router.workspaceSlug;
      const id = rootStore.workspaceRoot.currentWorkspace?.id;
      return slug && id ? { slug, id } : undefined;
    },
    loadedList: () => {
      if (store.fetchStatus === "complete") return "complete";
      return store.fetchStatus === "partial" ? "partial" : undefined;
    },
    joinedProjects: (workspaceId) => snapshotJoined(workspaceProjects(workspaceId), workspaceId),
    projectIds: (workspaceId) => workspaceProjects(workspaceId).map((project) => project.id),
    hasProject: (projectId) => !!store.projectMap[projectId],
    fetchList: async (workspaceSlug, list) => {
      // The store's own fetch sets `loader` to "init-loader", and pages that wait for the projects (Home)
      // then unmount and fetch their widgets again: a visible flicker. The same requests and the same
      // merge, without the loader.
      const service = await getProjectService();
      const [projects] = await Promise.all([
        list === "complete" ? service.getProjects(workspaceSlug) : service.getProjectsLite(workspaceSlug),
        // the roles are what the permission checks of every page read; the response replaces them all
        rootStore.user.permission.fetchUserProjectPermissions(workspaceSlug),
      ]);
      runInAction(() => {
        for (const project of projects) update(store.projectMap, [project.id], (p) => ({ ...p, ...project }));
      });
      return projects;
    },
    removeProjects: (_workspaceSlug, projectIds) => {
      runInAction(() => {
        for (const projectId of projectIds) {
          delete store.projectMap[projectId];
          if (rootStore.favorite.entityMap[projectId]) rootStore.favorite.removeFavoriteFromStore(projectId);
        }
      });
    },
    fetchDetails: async (workspaceSlug, projectId) => {
      await store.fetchProjectDetails(workspaceSlug, projectId);
    },
    getPathname: () => window.location.pathname,
    getPeekProjectId: () => rootStore.issue.issueDetail.peekIssue?.projectId,
    closePeek: () => rootStore.issue.issueDetail.setPeekIssue(undefined),
    notifyLost: (project) => {
      const host = getProjectHost();
      if (!host) return;
      void showToast(host.t(NOTICE_KEYS[project.reason], { projectName: project.name }));
    },
    navigate: (path) => {
      const host = getProjectHost();
      if (host) host.navigate(path);
      // no router yet (the layout has not rendered): a plain navigation still gets the user out
      else window.location.assign(path);
    },
  };
};
