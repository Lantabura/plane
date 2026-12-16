/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ModelClass } from "./models";
import { allColumns, modelsByTable } from "./models";

export type Grant = { table: string; columns: string[]; role: string };

/** `GRANT SELECT (a, b) ON t TO role;` (comments and line breaks allowed). Whole-table grants are returned with no columns. */
export function parseGrants(sql: string): Grant[] {
  const noComments = sql.replace(/--.*$/gm, "");
  const grants: Grant[] = [];
  const re = /GRANT\s+SELECT\s*(?:\(([^)]*)\))?\s*ON\s+(?:TABLE\s+)?([\w.]+)\s+TO\s+(\w+)/gi;
  for (const m of noComments.matchAll(re)) {
    const columns = (m[1] ?? "")
      .split(",")
      // a quoted identifier ("default", a keyword) is the same column
      .map((c) => c.trim().replace(/^"(.*)"$/, "$1"))
      .filter(Boolean);
    grants.push({ table: m[2]!, columns, role: m[3]! });
  }
  return grants;
}

/** One error per missing table or column. `classes`: every model class of the Django app. */
export function checkGrants(grants: Grant[], classes: ModelClass[]): string[] {
  const errors: string[] = [];
  const tables = modelsByTable(classes);
  const byName = new Map(classes.map((c) => [c.name, c]));
  for (const g of grants) {
    const model = tables.get(g.table);
    if (!model) {
      errors.push(`table ${g.table}: no Django model has this db_table (renamed or removed upstream?)`);
      continue;
    }
    if (g.columns.length === 0) {
      errors.push(`table ${g.table}: whole-table grant (no column list). Grants must name columns.`);
      continue;
    }
    const have = allColumns(model, byName);
    for (const c of g.columns)
      if (!have.has(c)) errors.push(`${g.table}.${c}: no such column in model ${model.name} (${model.file})`);
  }
  return errors;
}
