/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TIssue } from "@plane/types";
import { APIService } from "@/services/api.service";

class RealtimeIssueService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  /**
   * The given work items in board format (no description). `params` takes the board's `filters` and
   * `sub_issue`; never pass `group_by`, the endpoint then omits the id list of the grouped property.
   */
  async list(
    workspaceSlug: string,
    projectId: string,
    issueIds: string[],
    params: { filters?: string; sub_issue?: string | boolean } = {}
  ): Promise<TIssue[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/list/`, {
      params: { ...params, issues: issueIds.join(",") },
    }).then((response) => response?.data);
  }

  /** Ids of the project's work items changed after `since`. Deleted and archived ones are not listed. */
  async changedSince(workspaceSlug: string, projectId: string, since: Date, cursor?: string): Promise<string[]> {
    const page: { results: { id: string }[]; next_cursor: string | null; next_page_results: boolean } = await this.get(
      `/api/workspaces/${workspaceSlug}/projects/${projectId}/v2/issues/`,
      { params: { updated_at__gt: since.toISOString(), cursor } }
    ).then((response) => response?.data);
    const ids = page.results.map((issue) => issue.id);
    if (!page.next_page_results || !page.next_cursor) return ids;
    return ids.concat(await this.changedSince(workspaceSlug, projectId, since, page.next_cursor));
  }
}

export const realtimeIssueService = new RealtimeIssueService();
