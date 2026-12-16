/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { changeRow, ChecksumWatcher, type ChecksumReader } from "./checksum-watch";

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
 * `updated_at` alone, so polling by time never sees it. A changed project reports all its member rows,
 * so the membership cache expires for those users and an `entity` event with `e: "member"` follows.
 */
export function memberChecksums(reader: MemberReader): ChecksumReader {
  return {
    name: "member",
    async checksums() {
      return (await reader.checksums()).map(({ projectId, workspaceId, checksum }) => ({
        key: projectId,
        projectId,
        workspaceId,
        checksum,
      }));
    },
    async rowsFor({ projectId, workspaceId }, nowUs) {
      return (await reader.membersOf(projectId)).map((member) =>
        changeRow({ table: "project_members", id: member.id, ts: nowUs, workspaceId, projectId, userId: member.userId })
      );
    },
  };
}

export class MemberWatcher extends ChecksumWatcher {
  constructor(reader: MemberReader, everyPolls = 1) {
    super(memberChecksums(reader), everyPolls);
  }
}
