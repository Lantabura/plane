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
}

export const realtimeIssueService = new RealtimeIssueService();
