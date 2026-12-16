/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Connects home-core.ts to the Recents widget and its service.
import type { TActivityEntityData, TIssueEntityData, TProjectEntityData } from "@plane/types";
import { WorkspaceService } from "@/services/workspace.service";
import type { RootStore } from "@/store/root.store";
import type { THomeList, THomeSyncDeps } from "./home-core";
import { getRegisteredRecents } from "./home-recents";
import type { TRecentsHandle } from "./home-recents";

const ALL = "all item";

const workspaceService = new WorkspaceService();

const toList = (handle: TRecentsHandle): THomeList => {
  const data = handle.getData();
  const issueIds = new Set<string>();
  const projectIds = new Set<string>();
  for (const activity of data ?? []) {
    if (activity.entity_name === "issue") {
      const issue = activity.entity_data as TIssueEntityData | undefined;
      if (!issue) continue;
      issueIds.add(issue.id);
      if (issue.project_id) projectIds.add(issue.project_id);
    } else if (activity.entity_name === "project") {
      const project = activity.entity_data as TProjectEntityData | undefined;
      if (project) projectIds.add(project.id);
    }
  }
  return { key: handle.filter, isReady: data !== undefined, issueIds, projectIds };
};

export const createHomeDeps = (rootStore: RootStore): THomeSyncDeps => {
  const getWorkspace = () => {
    const slug = rootStore.router.workspaceSlug;
    const id = rootStore.workspaceRoot.currentWorkspace?.id;
    return slug && id ? { slug, id } : undefined;
  };
  // only what belongs to the workspace on screen
  const handles = () => getRegisteredRecents().filter((handle) => handle.workspaceSlug === getWorkspace()?.slug);

  return {
    getWorkspace,
    getLists: () => {
      const workspace = getWorkspace();
      return workspace ? handles().map(toList) : [];
    },
    fetchList: (workspaceSlug, key) =>
      workspaceService.fetchWorkspaceRecents(workspaceSlug, key === ALL ? undefined : key),
    replaceList: (key, data) => {
      const handle = handles().find((entry) => entry.filter === key);
      if (!handle) return false;
      handle.replace(data as TActivityEntityData[]);
      return true;
    },
  };
};
