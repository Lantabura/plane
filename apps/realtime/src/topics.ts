/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { SourceTable, Topic } from "./types";

// issue_activities.field -> topics, for every field written by
// apps/api/plane/bgtasks/issue_activities_task.py (v1.5.1). The verb never changes the outcome,
// so it is only listed in the comments. `activity` is added to every row by activityTopics().
// `""` stands for a NULL field: "created the issue" (verb created, or updated for a published draft).
const FIELD_TOPICS: Record<string, readonly Topic[]> = {
  "": ["props"],
  // updated
  name: ["props"],
  description: ["description"],
  parent: ["props", "sub_issues"],
  priority: ["props"],
  state: ["props"],
  target_date: ["props"],
  start_date: ["props"],
  labels: ["props"],
  assignees: ["props"],
  archived_at: ["props"],
  // updated, removed ("estimate_" + estimate type)
  estimate_points: ["props"],
  estimate_categories: ["props"],
  // deleted
  issue: ["props"],
  // created, updated, deleted
  comment: ["comments"],
  // created, updated, deleted
  cycles: ["props"],
  // created, deleted
  modules: ["props"],
  // Cards show link and attachment counts, hence `props`.
  link: ["links", "props"],
  attachment: ["attachments", "props"],
  // created, deleted. Used for issue and comment reactions alike, and the row does not say which.
  reaction: ["reactions", "comments"],
  // updated, deleted. The web app does not show votes, only the activity list changes.
  vote: [],
  // updated, deleted (relation types and their inverses)
  blocked_by: ["relations"],
  blocking: ["relations"],
  relates_to: ["relations"],
  duplicate: ["relations"],
  start_before: ["relations"],
  start_after: ["relations"],
  finish_before: ["relations"],
  finish_after: ["relations"],
  implemented_by: ["relations"],
  implements: ["relations"],
  // created, updated, deleted
  draft: ["props"],
  // verb is the new intake status
  intake: ["props"],
};

export const KNOWN_FIELDS: readonly string[] = Object.keys(FIELD_TOPICS);

export function activityTopics(field: string | null): Topic[] {
  const key = field ?? "";
  const topics = Object.hasOwn(FIELD_TOPICS, key) ? FIELD_TOPICS[key] : (["props"] as const);
  return [...topics, "activity"];
}

/** Issue-child tables polled as a safety net for changes without a usable activity row. */
export const ISSUE_TABLE_TOPICS: Partial<Record<SourceTable, readonly Topic[]>> = {
  issues: ["props"],
  cycle_issues: ["props"],
  module_issues: ["props"],
  issue_assignees: ["props"],
  issue_labels: ["props"],
  issue_comments: ["comments"],
  // Plane writes no activity when only a link's title changes.
  issue_links: ["links"],
  // deleting an accepted intake item soft-deletes only this row, without an activity
  intake_issues: ["props"],
};
