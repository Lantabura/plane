/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Audience, ChangeRow } from "./types";

export type Access = { projects: Set<string>; workspaces: Set<string> };

export function canReceive(userId: string, access: Access, audience: Audience): boolean {
  if ("user" in audience) return audience.user === userId;
  if ("project" in audience) return access.projects.has(audience.project);
  return access.workspaces.has(audience.workspace);
}

/** Active project and workspace memberships per user. */
export class MembershipCache {
  private readonly load: (userId: string) => Promise<Access>;
  private readonly ttlMs: number;
  private readonly clock: () => number;
  private readonly entries = new Map<string, { access: Access; at: number }>();

  constructor(load: (userId: string) => Promise<Access>, ttlMs = 60_000, clock: () => number = Date.now) {
    this.load = load;
    this.ttlMs = ttlMs;
    this.clock = clock;
  }

  /** Falls back to the stale entry when the reload fails; throws only if there is none. */
  async get(userId: string): Promise<Access> {
    const entry = this.entries.get(userId);
    if (entry && this.clock() - entry.at < this.ttlMs) return entry.access;
    try {
      const access = await this.load(userId);
      this.entries.set(userId, { access, at: this.clock() });
      return access;
    } catch (error) {
      if (!entry) throw error;
      console.error("membership refresh failed:", error);
      return entry.access;
    }
  }

  /** Expires the users whose membership rows are in this batch. */
  invalidate(rows: readonly ChangeRow[]): void {
    for (const row of rows) {
      if (row.table !== "project_members" && row.table !== "workspace_members") continue;
      const entry = row.userId ? this.entries.get(row.userId) : undefined;
      if (entry) entry.at = -Infinity;
    }
  }
}
