/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure decisions of the project sync: which projects this user lost and whether the open page is one of them.

/** The fields of a project that these decisions read; both the lite and the full list have them. */
export type TProjectLike = {
  id: string;
  name?: string;
  identifier?: string;
  /** null or missing when this user is not a member */
  member_role?: unknown;
  workspace?: string | { id: string };
};

export type TJoinedProject = { id: string; name: string; identifier: string };

/**
 * "removed": the project is still listed but this user is not a member. "gone": the project is not listed
 * any more, which is a deletion or a private project this user can no longer see; the client cannot tell
 * the two apart.
 */
export type TLostReason = "removed" | "gone";

export type TLostProject = TJoinedProject & { reason: TLostReason };

export const isJoined = (project: Pick<TProjectLike, "member_role">) => !!project.member_role;

export const workspaceIdOf = (project: Pick<TProjectLike, "workspace">) =>
  typeof project.workspace === "string" ? project.workspace : project.workspace?.id;

/** The projects of one workspace that this user is a member of. */
export const snapshotJoined = (projects: Iterable<TProjectLike>, workspaceId: string) => {
  const joined = new Map<string, TJoinedProject>();
  for (const project of projects) {
    if (workspaceIdOf(project) !== workspaceId || !isJoined(project)) continue;
    joined.set(project.id, { id: project.id, name: project.name ?? "", identifier: project.identifier ?? "" });
  }
  return joined;
};

/**
 * @param before the projects this tab showed as joined when the request started
 * @param server the response
 * @param hasLocally the store still has the project; false when this tab removed it itself meanwhile
 * (leaving a project), which is the user's own action and gets no notice
 */
export const findLostProjects = (
  before: ReadonlyMap<string, TJoinedProject>,
  server: ReadonlyMap<string, TProjectLike>,
  hasLocally: (projectId: string) => boolean
): TLostProject[] => {
  const lost: TLostProject[] = [];
  for (const project of before.values()) {
    const listed = server.get(project.id);
    if (!listed) {
      if (hasLocally(project.id)) lost.push({ ...project, reason: "gone" });
    } else if (!isJoined(listed)) {
      lost.push({ ...project, reason: "removed" });
    }
  }
  return lost;
};

export const projectsListPath = (workspaceSlug: string) => `/${workspaceSlug}/projects/`;

const BROWSE = /\/browse\/([^/]+)\/?$/;

/** Everything under `/projects/<id>/`, project settings included, and `/browse/<IDENTIFIER>-<n>`. */
export const isInsideProject = (pathname: string, project: Pick<TJoinedProject, "id" | "identifier">) => {
  if (pathname.includes(`/projects/${project.id}/`) || pathname.endsWith(`/projects/${project.id}`)) return true;
  const item = BROWSE.exec(pathname)?.[1];
  if (!item || !project.identifier) return false;
  const dash = item.lastIndexOf("-");
  return dash > 0 && item.slice(0, dash).toUpperCase() === project.identifier.toUpperCase();
};

export const shouldRedirect = (pathname: string, lost: readonly TLostProject[]) =>
  lost.some((project) => isInsideProject(pathname, project));

/** The project whose pages (or settings) are open, from the path. */
export const openProjectId = (pathname: string) => /\/projects\/([^/]+)/.exec(pathname)?.[1];
