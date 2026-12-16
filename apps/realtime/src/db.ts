/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// All SQL of the service. Every column read here is granted in sql/grants.sql.
import { SQL } from "bun";
import type { ChangeReader } from "./change-source";
import { changeRow, type ChecksumReader } from "./checksum-watch";
import type { MemberReader } from "./member-watch";
import type { Access } from "./membership";
import { pageIdOf, pageRow } from "./page-watch";
import type { LoadParents } from "./parents";
import type { ChangeRow, SourceTable } from "./types";

const SINCE = "to_timestamp($1::double precision / 1000000)";

type Columns = {
  from?: string;
  id?: string;
  workspace?: string;
  project?: string;
  actor?: string;
  issue?: string;
  field?: string;
  oldIdentifier?: string;
  newIdentifier?: string;
  user?: string;
  entity?: string;
  parent?: string;
  /** Columns whose change counts. Bulk soft deletes set deleted_at without bumping updated_at. */
  times?: string[];
};

const text = (expression = "NULL") => `(${expression})::text`;

function select(table: SourceTable, columns: Columns): string {
  const times = columns.times ?? ["updated_at", "deleted_at"];
  const time = times.length > 1 ? `GREATEST(${times.join(", ")})` : times[0];
  return `SELECT '${table}' AS "table", ${text(columns.id ?? "id")} AS id,
    ${text(columns.workspace ?? "workspace_id")} AS "workspaceId",
    ${text(columns.project)} AS "projectId",
    ${text(columns.actor)} AS "actorId",
    ${text(columns.issue)} AS "issueId",
    ${text(columns.field)} AS field,
    ${text(columns.oldIdentifier)} AS "oldIdentifier",
    ${text(columns.newIdentifier)} AS "newIdentifier",
    ${text(columns.user)} AS "userId",
    ${text(columns.entity)} AS "entityId",
    ${text(columns.parent)} AS "parentId",
    ((extract(epoch FROM ${time}) * 1000000)::bigint)::text AS ts
  FROM ${columns.from ?? table}
  WHERE ${times.map((column) => `${column} > ${SINCE}`).join(" OR ")}`;
}

const audited = { project: "project_id", actor: "updated_by_id" };

export const CHANGES_QUERY = [
  // The activity of a relation to another project carries the other side's project, so the
  // project and workspace come from the issue itself.
  select("issue_activities", {
    from: "issue_activities a LEFT JOIN issues i ON i.id = a.issue_id",
    id: "a.id",
    workspace: "COALESCE(i.workspace_id, a.workspace_id)",
    project: "COALESCE(i.project_id, a.project_id)",
    actor: "a.actor_id",
    issue: "a.issue_id",
    field: "a.field",
    oldIdentifier: "a.old_identifier",
    newIdentifier: "a.new_identifier",
    times: ["a.created_at"],
  }),
  select("issues", { ...audited, parent: "parent_id" }),
  ...(
    [
      "cycle_issues",
      "module_issues",
      "issue_assignees",
      "issue_labels",
      "issue_comments",
      "issue_links",
      "intake_issues",
    ] as const
  ).map((table) => select(table, { ...audited, issue: "issue_id" })),
  // "Mark all as read" sets read_at with bulk_update, which leaves updated_at alone.
  select("notifications", { user: "receiver_id", times: ["updated_at", "deleted_at", "read_at"] }),
  ...(["states", "labels", "cycles", "modules", "issue_views", "estimates"] as const).map((table) =>
    select(table, audited)
  ),
  select("estimate_points", { ...audited, entity: "estimate_id" }),
  // project_pages: see the page checksum below, which also keeps private pages to their owner
  select("project_members", { ...audited, user: "member_id" }),
  select("projects", { actor: "updated_by_id", project: "id" }),
  select("workspace_members", {
    id: "workspace_id::text || ':' || member_id::text",
    user: "member_id",
  }),
].join("\nUNION ALL\n");

export type Database = ChangeReader & {
  accessFor(userId: string): Promise<Access>;
  parents: LoadParents;
  members: MemberReader;
  /** Estimate points (`bulk_update` of key and value) and default states (`QuerySet.update`). */
  checksums: ChecksumReader[];
};

export function createDatabase(url: string): Database {
  const sql = new SQL(url, { max: 3, connectionTimeout: 10 });

  return {
    async now() {
      const [row] = await sql`SELECT ((extract(epoch FROM now()) * 1000000)::bigint)::text AS us`;
      return BigInt(row.us);
    },

    async changesSince(sinceUs) {
      const rows: (Omit<ChangeRow, "ts"> & { ts: string })[] = await sql.unsafe(CHANGES_QUERY, [sinceUs.toString()]);
      return rows.map(({ ts, ...row }) => Object.assign(row, { ts: BigInt(ts) }));
    },

    async parents() {
      const rows: { id: string; parent: string }[] = await sql`
        SELECT id::text AS id, parent_id::text AS parent FROM issues WHERE parent_id IS NOT NULL`;
      return rows.map(({ id, parent }): [string, string] => [id, parent]);
    },

    members: {
      // Live rows only: a soft delete removes the row from the checksum, which counts as a change.
      // Role is not granted, and no access decision depends on it.
      async checksums() {
        return sql`
          SELECT project_id::text AS "projectId", workspace_id::text AS "workspaceId",
                 md5(string_agg(concat_ws(':', id, member_id, is_active), ',' ORDER BY id)) AS checksum
            FROM project_members WHERE deleted_at IS NULL
           GROUP BY project_id, workspace_id`;
      },
      async membersOf(projectId) {
        return sql`
          SELECT id::text AS id, member_id::text AS "userId" FROM project_members
           WHERE project_id = ${projectId}::uuid AND deleted_at IS NULL`;
      },
    },

    checksums: [
      {
        name: "estimate",
        async checksums() {
          return sql`
            SELECT estimate_id::text AS key, project_id::text AS "projectId", workspace_id::text AS "workspaceId",
                   md5(string_agg(concat_ws(':', id, key, value), ',' ORDER BY id)) AS checksum
              FROM estimate_points WHERE deleted_at IS NULL
             GROUP BY estimate_id, project_id, workspace_id`;
        },
        async rowsFor({ key, projectId, workspaceId }, nowUs) {
          return [changeRow({ table: "estimates", id: key, ts: nowUs, workspaceId, projectId })];
        },
      },
      {
        name: "default state",
        // The checksum is the id of the default state itself.
        async checksums() {
          return sql`
            SELECT project_id::text AS key, project_id::text AS "projectId", workspace_id::text AS "workspaceId",
                   COALESCE(string_agg(id::text, ',' ORDER BY id) FILTER (WHERE "default"), '') AS checksum
              FROM states WHERE deleted_at IS NULL
             GROUP BY project_id, workspace_id`;
        },
        async rowsFor({ checksum, projectId, workspaceId }, nowUs) {
          return [
            changeRow({ table: "states", id: checksum.split(",")[0] || projectId, ts: nowUs, workspaceId, projectId }),
          ];
        },
      },
      {
        name: "page",
        // One key per (page, project). Deleted rows stay in for a day, so that their delete is seen.
        async checksums() {
          return sql`
            SELECT pp.page_id::text || ':' || pp.project_id::text AS key, pp.project_id::text AS "projectId",
                   pp.workspace_id::text AS "workspaceId",
                   concat_ws('|', pg.access, pg.owned_by_id,
                     md5(concat_ws(':', pg.name, pg.is_locked, pg.archived_at, pg.parent_id, pg.deleted_at,
                                   pp.deleted_at))) AS checksum
              FROM project_pages pp JOIN pages pg ON pg.id = pp.page_id
             WHERE (pp.deleted_at IS NULL OR pp.deleted_at > now() - interval '1 day')
               AND (pg.deleted_at IS NULL OR pg.deleted_at > now() - interval '1 day')`;
        },
        async rowsFor(entry, nowUs, previous) {
          const [page]: { actor: string | null }[] = await sql`
            SELECT updated_by_id::text AS actor FROM pages WHERE id = ${pageIdOf(entry.key)}::uuid`;
          return [pageRow(entry, previous, page?.actor ?? null, nowUs)];
        },
      },
    ],

    async accessFor(userId) {
      const rows: { kind: "project" | "workspace"; id: string }[] = await sql`
        SELECT 'project' AS kind, project_id::text AS id FROM project_members
         WHERE member_id = ${userId}::uuid AND is_active AND deleted_at IS NULL
        UNION ALL
        SELECT 'workspace', workspace_id::text FROM workspace_members
         WHERE member_id = ${userId}::uuid AND is_active AND deleted_at IS NULL`;
      const access: Access = { projects: new Set(), workspaces: new Set() };
      for (const row of rows) access[row.kind === "project" ? "projects" : "workspaces"].add(row.id);
      return access;
    },
  };
}
