/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Connects entity-sync to the MobX stores. The store fetch functions only ever add to their maps (and
// do not skip when the list is loaded), so what was deleted elsewhere is dropped here.
import { runInAction } from "mobx";
import type { IEstimate } from "@/store/estimates/estimate";
import type { RootStore } from "@/store/root.store";
import { reconcileIds } from "./decisions";
import type { TEntityAdapter, TEntityAdapters } from "./entity-sync";

type TListStore<T extends { id: string }> = {
  /** the whole map of the store, all projects */
  map: Record<string, T | undefined>;
  projectIdOf: (entry: T) => string | null | undefined;
  /** entries that this fetch never returns, e.g. archived cycles */
  isOutOfScope?: (entry: T) => boolean;
};

/**
 * Runs `fetch` (a store action that merges the response into the map) and removes the project's entries
 * that the response no longer has. Entries added meanwhile by this tab stay.
 */
export const refetchList = async <T extends { id: string }>(
  store: TListStore<T>,
  projectId: string,
  fetch: () => Promise<readonly { id: string }[] | undefined>
) => {
  const ownIds = () =>
    Object.values(store.map)
      .filter((entry): entry is T => !!entry && store.projectIdOf(entry) === projectId)
      .map((entry) => entry.id);

  const before = ownIds();
  const server = await fetch();
  // the store swallowed an error
  if (!server) throw new Error("list not fetched");

  const keep = (id: string) => {
    const entry = store.map[id];
    return !!entry && !!store.isOutOfScope?.(entry);
  };
  const { removed } = reconcileIds(
    before,
    ownIds(),
    server.map((entry) => entry.id),
    keep
  );
  runInAction(() => {
    for (const id of removed) delete store.map[id];
  });
};

/**
 * For store fetches that return nothing (cycles, modules): they replace every entry the server returned
 * with a new object, so the entries that changed identity are the response.
 * @param confirmEmpty asks the server directly; reached when no entry was replaced, which means an empty
 * list or an error the store swallowed
 */
export const fetchThroughStore = async <T extends { id: string }>(
  store: Pick<TListStore<T>, "map" | "projectIdOf">,
  projectId: string,
  run: () => Promise<unknown>,
  confirmEmpty: () => Promise<readonly { id: string }[]>
): Promise<readonly { id: string }[]> => {
  const own = () =>
    Object.values(store.map).filter((entry): entry is T => !!entry && store.projectIdOf(entry) === projectId);
  const before = new Map(own().map((entry) => [entry.id, entry]));
  await run();
  const replaced = own().filter((entry) => before.get(entry.id) !== entry);
  if (replaced.length > 0) return replaced;

  const server = await confirmEmpty();
  if (server.length > 0) throw new Error("the store did not take over the list");
  return server;
};

/** Direct requests, for the stores whose fetch returns nothing. */
export type TListServer = {
  getCycles: (workspaceSlug: string, projectId: string) => Promise<readonly { id: string }[]>;
  getModules: (workspaceSlug: string, projectId: string) => Promise<readonly { id: string }[]>;
};

export const createEntityAdapters = (rootStore: RootStore, server: TListServer): TEntityAdapters => {
  const slug = () => rootStore.router.workspaceSlug ?? "";

  const state: TEntityAdapter = {
    isLoaded: (projectId) => !!(rootStore.state.fetchedMap[projectId] || rootStore.state.fetchedMap[slug()]),
    isKnown: (_projectId, id) => !!rootStore.state.stateMap[id],
    loadedProjectIds: () => Object.keys(rootStore.state.fetchedMap).filter((key) => key !== slug()),
    refetch: (workspaceSlug, projectId) =>
      refetchList({ map: rootStore.state.stateMap, projectIdOf: (entry) => entry.project_id }, projectId, () =>
        rootStore.state.fetchProjectStates(workspaceSlug, projectId)
      ),
  };

  const label: TEntityAdapter = {
    isLoaded: (projectId) => !!(rootStore.label.fetchedMap[projectId] || rootStore.label.fetchedMap[slug()]),
    isKnown: (_projectId, id) => !!rootStore.label.labelMap[id],
    loadedProjectIds: () => Object.keys(rootStore.label.fetchedMap).filter((key) => key !== slug()),
    refetch: (workspaceSlug, projectId) =>
      refetchList({ map: rootStore.label.labelMap, projectIdOf: (entry) => entry.project_id }, projectId, () =>
        rootStore.label.fetchProjectLabels(workspaceSlug, projectId)
      ),
  };

  const cycle: TEntityAdapter = {
    isLoaded: (projectId) => !!rootStore.cycle.fetchedMap[projectId],
    isKnown: (_projectId, id) => !!rootStore.cycle.cycleMap[id],
    loadedProjectIds: () => Object.keys(rootStore.cycle.fetchedMap),
    refetch: (workspaceSlug, projectId) =>
      refetchList(
        {
          map: rootStore.cycle.cycleMap,
          projectIdOf: (entry) => entry.project_id,
          // the list of cycles has no archived ones, they come with their own request
          isOutOfScope: (entry) => !!entry.archived_at,
        },
        projectId,
        () =>
          fetchThroughStore(
            { map: rootStore.cycle.cycleMap, projectIdOf: (entry) => entry.project_id },
            projectId,
            () => rootStore.cycle.fetchAllCycles(workspaceSlug, projectId),
            () => server.getCycles(workspaceSlug, projectId)
          )
      ),
  };

  const module: TEntityAdapter = {
    isLoaded: (projectId) => !!rootStore.module.fetchedMap[projectId],
    isKnown: (_projectId, id) => !!rootStore.module.moduleMap[id],
    loadedProjectIds: () => Object.keys(rootStore.module.fetchedMap),
    refetch: (workspaceSlug, projectId) =>
      refetchList(
        {
          map: rootStore.module.moduleMap,
          projectIdOf: (entry) => entry.project_id,
          isOutOfScope: (entry) => !!entry.archived_at,
        },
        projectId,
        () =>
          fetchThroughStore(
            { map: rootStore.module.moduleMap, projectIdOf: (entry) => entry.project_id },
            projectId,
            () => rootStore.module.fetchModules(workspaceSlug, projectId),
            () => server.getModules(workspaceSlug, projectId)
          )
      ),
  };

  const members = rootStore.memberRoot.project;
  const member: TEntityAdapter = {
    isLoaded: (projectId) => !!members.projectMemberFetchStatusMap[projectId],
    isKnown: (projectId, id) => !!members.projectMemberMap[projectId]?.[id],
    loadedProjectIds: () => Object.keys(members.projectMemberFetchStatusMap),
    refetch: async (workspaceSlug, projectId) => {
      // `true` replaces the project's members in one step
      const list = await members.fetchProjectMembers(workspaceSlug, projectId, true);
      // someone who joined the workspace a moment ago has no name and avatar yet
      if (list.some((entry) => !rootStore.memberRoot.memberMap[entry.member])) {
        await rootStore.memberRoot.workspace.fetchWorkspaceMembers(workspaceSlug);
      }
    },
  };

  const estimates = rootStore.projectEstimate;
  const estimatesOf = (projectId: string) =>
    Object.values(estimates.estimates).filter((entry) => entry?.project === projectId);
  const estimate: TEntityAdapter = {
    // The store keeps no record of fetched projects. A project of this tab counts: estimate events are rare,
    // and a first estimate must show in the settings page and the dropdowns that asked for none.
    isLoaded: (projectId) =>
      estimatesOf(projectId).length > 0 || !!rootStore.projectRoot.project.getProjectById(projectId),
    isKnown: (_projectId, id) => !!estimates.estimates[id],
    // after missed events only the projects whose estimates were actually loaded
    loadedProjectIds: () => [
      ...new Set(
        Object.values(estimates.estimates)
          .map((entry) => entry?.project)
          .filter((id): id is string => !!id)
      ),
    ],
    refetch: (workspaceSlug, projectId) =>
      refetchList(
        // every stored estimate has its id (the store keys it by id); the points come with the estimate
        {
          map: estimates.estimates as Record<string, (IEstimate & { id: string }) | undefined>,
          projectIdOf: (entry) => entry.project,
        },
        projectId,
        async () =>
          (await estimates.getProjectEstimates(workspaceSlug, projectId))?.filter((entry) => !!entry.id) as
            | { id: string }[]
            | undefined
      ),
  };

  return { state, label, cycle, module, member, estimate };
};
