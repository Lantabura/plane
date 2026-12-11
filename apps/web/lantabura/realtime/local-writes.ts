/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// When did this tab last change a work item itself? Used to hold back server data that would race the
// optimistic update. Marked from IssueStore.updateIssue; the realtime sync never calls that method.

// IssueSubIssuesStore writes this one as a side effect of reading
const DERIVED_KEYS = new Set(["sub_issues_count"]);

export class LocalWriteLog {
  private writes = new Map<string, number>();
  private latest: number | undefined;

  mark(issueId: string, changedKeys: string[], at = Date.now()) {
    if (changedKeys.every((key) => DERIVED_KEYS.has(key))) return;
    this.writes.set(issueId, at);
    this.latest = at;
  }

  lastWriteAt = (issueId: string): number | undefined => this.writes.get(issueId);

  latestWriteAt = (): number | undefined => this.latest;
}

export const localWrites = new LocalWriteLog();

export const markLocalWrite = (issueId: string, data: object) => localWrites.mark(issueId, Object.keys(data));
