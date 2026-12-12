/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- one changed project at a time */

import type { ChangeRow } from "./types";

export type ProjectChecksum = { projectId: string; workspaceId: string; checksum: string };
export type ProjectMemberRow = { id: string; userId: string };

export interface MemberReader {
  /** One checksum per project over its live `project_members` rows. */
  checksums(): Promise<ProjectChecksum[]>;
  /** The live `project_members` rows of one project. */
  membersOf(projectId: string): Promise<ProjectMemberRow[]>;
}

/**
 * Plane re-adds a removed project member with `bulk_update(["is_active", "role"])`, which leaves
 * `updated_at` alone, so polling by time never sees it. This compares a checksum of each project's
 * member rows instead, and reports the rows of a changed project like the timestamp path would,
 * so the membership cache expires for those users and an `entity` event with `e: "member"` follows.
 */
export class MemberWatcher {
  private known: Map<string, string> | null = null;
  private polls = 0;
  private lastError = "";

  constructor(
    private readonly reader: MemberReader,
    private readonly everyPolls = 1
  ) {}

  /** The first call only records. Never throws: a failing check must not stop the main poll. */
  async check(nowUs: bigint): Promise<ChangeRow[]> {
    if (this.polls++ % this.everyPolls !== 0) return [];
    try {
      const rows = await this.compare(nowUs);
      if (this.lastError) console.log("member check recovered");
      this.lastError = "";
      return rows;
    } catch (error) {
      const message = String(error);
      if (message !== this.lastError) console.log("member check failed:", error);
      this.lastError = message;
      return [];
    }
  }

  private async compare(nowUs: bigint): Promise<ChangeRow[]> {
    const current = await this.reader.checksums();
    if (!this.known) {
      this.known = new Map(current.map((entry) => [entry.projectId, entry.checksum]));
      return [];
    }

    const known = this.known;
    const rows: ChangeRow[] = [];
    const seen = new Set<string>();
    for (const { projectId, workspaceId, checksum } of current) {
      seen.add(projectId);
      if (known.get(projectId) === checksum) continue;
      let members: ProjectMemberRow[];
      try {
        members = await this.reader.membersOf(projectId);
      } catch (error) {
        // Keep the old checksum so the next check tries this project again.
        console.log("member rows unavailable:", error);
        continue;
      }
      known.set(projectId, checksum);
      for (const member of members) rows.push(memberRow(member, projectId, workspaceId, nowUs));
    }
    // A project whose rows are all gone has no members left to tell.
    for (const projectId of known.keys()) if (!seen.has(projectId)) known.delete(projectId);
    return rows;
  }
}

function memberRow(member: ProjectMemberRow, projectId: string, workspaceId: string, nowUs: bigint): ChangeRow {
  return {
    table: "project_members",
    id: member.id,
    ts: nowUs,
    workspaceId,
    projectId,
    actorId: null,
    issueId: null,
    field: null,
    oldIdentifier: null,
    newIdentifier: null,
    userId: member.userId,
    entityId: null,
    parentId: null,
  };
}
