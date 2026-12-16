/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TIssue, TIssuesResponse } from "@plane/types";
import { APIService } from "@/services/api.service";
import { CycleService } from "@/services/cycle.service";
import { IssueService } from "@/services/issue";
import { ModuleService } from "@/services/module.service";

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

const issueService = new IssueService();

/**
 * The board's own query reduced to one work item per group: every group's total comes with it. `params`
 * are the filter params of the board (`getFilterParams`).
 */
export const fetchGroupCounts = (
  workspaceSlug: string,
  projectId: string,
  params: Parameters<IssueService["getIssues"]>[2]
): Promise<TIssuesResponse> =>
  issueService.getIssues(workspaceSlug, projectId, { ...params, per_page: "1", cursor: "1:0:0" });

const cycleService = new CycleService();
const moduleService = new ModuleService();

/** The project's cycles and modules, fetched without the stores (see `fetchThroughStore`). */
export const listServer = {
  getCycles: (workspaceSlug: string, projectId: string) => cycleService.getCyclesWithParams(workspaceSlug, projectId),
  getModules: (workspaceSlug: string, projectId: string) => moduleService.getModules(workspaceSlug, projectId),
};

/**
 * The given work items of one project in list format, for a page that is not that project's board (Your Work,
 * workspace views). `params` are the page's own filter params reduced by `toListParams`.
 */
export const listForPage = (
  workspaceSlug: string,
  projectId: string,
  issueIds: string[],
  params: Record<string, string | boolean>
): Promise<TIssue[]> =>
  realtimeIssueService
    .get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/list/`, {
      params: { ...params, issues: issueIds.join(",") },
    })
    .then((response) => response?.data);
