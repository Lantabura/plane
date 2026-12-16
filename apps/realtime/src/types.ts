/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Event contract v1: lantabura/SPEC.md section 2.4. The frontend mirrors these types, so a change
// here is a change of the contract.

export type Topic =
  | "props"
  | "description"
  | "comments"
  | "reactions"
  | "links"
  | "attachments"
  | "relations"
  | "sub_issues"
  | "activity";

export type EntityKind = "state" | "label" | "cycle" | "module" | "view" | "estimate" | "member" | "project" | "page";

export type HelloData = { v: 1; me: string; server_time: string };

export type IssueItem = { i: string; a: (string | null)[]; t: Topic[] };
export type IssueData = { v: 1; w: string; p: string; items: IssueItem[] };

export type NotificationData = { v: 1; w: string };

export type EntityData = {
  v: 1;
  w: string;
  p: string | null;
  e: EntityKind;
  ids: string[];
  a: (string | null)[];
};

export type ResyncData = { v: 1; reason: string };

export type SourceTable =
  | "issue_activities"
  | "issues"
  | "cycle_issues"
  | "module_issues"
  | "issue_assignees"
  | "issue_labels"
  | "issue_comments"
  | "issue_links"
  | "intake_issues"
  | "notifications"
  | "states"
  | "labels"
  | "cycles"
  | "modules"
  | "issue_views"
  | "estimates"
  | "estimate_points"
  | "project_members"
  | "projects"
  | "project_pages"
  | "pages"
  | "workspace_members";

/** One changed database row, reduced to IDs. Every change source (polling today, CDC later) produces these. */
export type ChangeRow = {
  table: SourceTable;
  id: string;
  /** Time of the change in microseconds since the epoch. */
  ts: bigint;
  workspaceId: string;
  projectId: string | null;
  actorId: string | null;
  issueId: string | null;
  /** issue_activities.field */
  field: string | null;
  oldIdentifier: string | null;
  newIdentifier: string | null;
  /** notifications.receiver_id, or member_id of a membership row. */
  userId: string | null;
  /** The id to report in an entity event when it is not the row's own id. */
  entityId: string | null;
  /** issues.parent_id */
  parentId: string | null;
  /** The parent an `issues` row had before, when it differs. Set by ParentIndex, not by the source. */
  previousParentId?: string | null;
};

export type Audience = { project: string } | { workspace: string } | { user: string };

export type Delivery =
  | { to: Audience; event: "issue"; data: IssueData }
  | { to: Audience; event: "notification"; data: NotificationData }
  | { to: Audience; event: "entity"; data: EntityData };
