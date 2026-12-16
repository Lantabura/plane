/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { activityTopics, ISSUE_TABLE_TOPICS } from "./topics";
import type { Audience, ChangeRow, Delivery, EntityKind, SourceTable, Topic } from "./types";

const ENTITY_KINDS: Partial<Record<SourceTable, EntityKind>> = {
  states: "state",
  labels: "label",
  cycles: "cycle",
  modules: "module",
  issue_views: "view",
  estimates: "estimate",
  estimate_points: "estimate",
  project_members: "member",
  projects: "project",
  project_pages: "page",
  pages: "page",
};

type IssueDraft = {
  topics: Set<Topic>;
  activityActors: Set<string | null>;
  tableActors: Set<string | null>;
};
type IssueGroup = { w: string; p: string; items: Map<string, IssueDraft> };
type EntityGroup = {
  w: string;
  p: string | null;
  e: EntityKind;
  ids: Set<string>;
  actors: Set<string | null>;
};

/** Turns one batch of changed rows into the events to send, each with its audience. */
export function groupRows(rows: readonly ChangeRow[]): Delivery[] {
  const issueGroups = new Map<string, IssueGroup>();
  const entityGroups = new Map<string, EntityGroup>();
  const notifications = new Map<string, { user: string; w: string }>();
  // Someone added to or removed from a project: their own project list changed. A removed member is no
  // longer in the project's audience, so this goes to the user alone.
  const ownProjects = new Map<string, { user: string; w: string; ids: Set<string>; actors: Set<string | null> }>();
  const ownPages = new Map<
    string,
    { user: string; w: string; p: string; ids: Set<string>; actors: Set<string | null> }
  >();

  const addIssue = (row: ChangeRow, issueId: string, topics: readonly Topic[]) => {
    if (!row.projectId) return;
    const key = `${row.workspaceId}:${row.projectId}`;
    let group = issueGroups.get(key);
    if (!group) {
      group = { w: row.workspaceId, p: row.projectId, items: new Map() };
      issueGroups.set(key, group);
    }
    let draft = group.items.get(issueId);
    if (!draft) {
      draft = { topics: new Set(), activityActors: new Set(), tableActors: new Set() };
      group.items.set(issueId, draft);
    }
    for (const topic of topics) draft.topics.add(topic);
    (row.table === "issue_activities" ? draft.activityActors : draft.tableActors).add(row.actorId);
  };

  for (const row of rows) {
    if (row.table === "issue_activities") {
      // Deleted drafts are logged without an issue.
      if (!row.issueId) continue;
      const topics = activityTopics(row.field);
      addIssue(row, row.issueId, topics);
      if (row.field === "parent") {
        for (const parent of [row.oldIdentifier, row.newIdentifier]) {
          if (parent && parent !== row.issueId) addIssue(row, parent, topics);
        }
      }
      continue;
    }

    const issueTopics = ISSUE_TABLE_TOPICS[row.table];
    if (issueTopics) {
      const issueId = row.table === "issues" ? row.id : row.issueId;
      if (issueId) addIssue(row, issueId, issueTopics);
      // A parent lists its sub work items, so any change of one (create, delete, archive, move) shows there.
      if (row.table === "issues") {
        for (const parent of [row.parentId, row.previousParentId]) {
          if (parent && parent !== row.id) addIssue(row, parent, ["sub_issues"]);
        }
      }
      continue;
    }

    if (row.table === "notifications") {
      if (row.userId) {
        notifications.set(`${row.userId}:${row.workspaceId}`, {
          user: row.userId,
          w: row.workspaceId,
        });
      }
      continue;
    }

    // A private page: only its owner hears of it (page-watch.ts).
    if (row.table === "pages" && row.userId && row.projectId) {
      const key = `${row.userId}:${row.workspaceId}:${row.projectId}`;
      let own = ownPages.get(key);
      if (!own) {
        own = { user: row.userId, w: row.workspaceId, p: row.projectId, ids: new Set(), actors: new Set() };
        ownPages.set(key, own);
      }
      own.ids.add(row.id);
      own.actors.add(row.actorId);
      continue;
    }

    if (row.table === "project_members" && row.userId && row.projectId) {
      const key = `${row.userId}:${row.workspaceId}`;
      let own = ownProjects.get(key);
      if (!own) {
        own = { user: row.userId, w: row.workspaceId, ids: new Set(), actors: new Set() };
        ownProjects.set(key, own);
      }
      own.ids.add(row.projectId);
      own.actors.add(row.actorId);
    }

    const kind = ENTITY_KINDS[row.table];
    // workspace_members rows only invalidate the membership cache.
    if (!kind) continue;
    // A project event concerns the whole workspace (a new project has no other audience yet).
    const p = kind === "project" ? null : row.projectId;
    const key = `${row.workspaceId}:${p}:${kind}`;
    let group = entityGroups.get(key);
    if (!group) {
      group = { w: row.workspaceId, p, e: kind, ids: new Set(), actors: new Set() };
      entityGroups.set(key, group);
    }
    group.ids.add(row.entityId ?? row.id);
    group.actors.add(row.actorId);
  }

  const deliveries: Delivery[] = [];
  for (const { w, p, e, ids, actors } of entityGroups.values()) {
    const to: Audience = p ? { project: p } : { workspace: w };
    deliveries.push({ to, event: "entity", data: { v: 1, w, p, e, ids: [...ids], a: [...actors] } });
  }
  for (const { w, p, items } of issueGroups.values()) {
    deliveries.push({
      to: { project: p },
      event: "issue",
      data: {
        v: 1,
        w,
        p,
        items: [...items].map(([i, draft]) => ({
          i,
          // The background worker bumps issues.updated_at without touching updated_by_id, so a
          // table row can name an earlier editor. Activity rows name the real actor.
          a: [...(draft.activityActors.size ? draft.activityActors : draft.tableActors)],
          t: [...draft.topics],
        })),
      },
    });
  }
  for (const { user, w, ids, actors } of ownProjects.values()) {
    deliveries.push({
      to: { user },
      event: "entity",
      data: { v: 1, w, p: null, e: "project", ids: [...ids], a: [...actors] },
    });
  }
  for (const { user, w, p, ids, actors } of ownPages.values()) {
    deliveries.push({ to: { user }, event: "entity", data: { v: 1, w, p, e: "page", ids: [...ids], a: [...actors] } });
  }
  for (const { user, w } of notifications.values()) {
    deliveries.push({ to: { user }, event: "notification", data: { v: 1, w } });
  }
  return deliveries;
}
