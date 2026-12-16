/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { checkGrants, parseGrants } from "../lib/grants";
import { allColumns, modelsByTable, parseModelClasses, tableOf } from "../lib/models";

const classes = parseModelClasses("models.py", readFileSync(path.join(import.meta.dir, "fixtures/models.py"), "utf8"));
const byName = new Map(classes.map((c) => [c.name, c]));

describe("parseModelClasses", () => {
  test("reads classes, bases (also over several lines) and abstract", () => {
    expect(byName.get("AuditModel")!.bases).toEqual(["TimeAuditModel", "UserAuditModel", "SoftDeleteModel"]);
    expect(byName.get("Label")!.bases).toEqual(["ProjectBaseModel"]);
    expect(byName.get("BaseModel")!.abstract).toBe(true);
    expect(byName.get("State")!.abstract).toBe(false);
  });
  test("foreign keys become <name>_id, db_column wins, many-to-many and non-fields are skipped", () => {
    const state = byName.get("State")!;
    expect([...state.columns.keys()].toSorted()).toEqual(["group", "name", "parent_state_pk"]);
    expect([...byName.get("UserAuditModel")!.columns.keys()]).toEqual(["created_by_id", "updated_by_id"]);
    expect([...byName.get("Label")!.columns.keys()]).toEqual(["name", "owner_id"]);
  });
  test("a class level statement that is not a field is ignored", () => {
    expect(byName.get("SoftDeleteModel")!.columns.has("objects")).toBe(false);
  });
  test("table: db_table, else Django's default db_<model>", () => {
    expect(tableOf(byName.get("State")!)).toBe("states");
    expect(tableOf(byName.get("Label")!)).toBe("db_label");
    expect(modelsByTable(classes).has("db_baseModel".toLowerCase())).toBe(false);
  });
  test("inherited columns include audit, soft delete and project fields", () => {
    const cols = allColumns(byName.get("Cycle")!, byName);
    for (const c of [
      "id",
      "created_at",
      "updated_at",
      "created_by_id",
      "updated_by_id",
      "deleted_at",
      "project_id",
      "workspace_id",
    ])
      expect(cols.has(c)).toBe(true);
  });
});

describe("parseGrants / checkGrants", () => {
  const sql = `-- comment: GRANT SELECT (x) ON nothing TO nobody;
BEGIN;
GRANT SELECT (id, project_id,
              deleted_at)
  ON states TO plane_realtime;
GRANT SELECT (id, wat) ON cycles TO plane_realtime;
GRANT SELECT (id) ON missing_table TO plane_realtime;
GRANT SELECT ON states TO plane_realtime;
COMMIT;`;
  const grants = parseGrants(sql);
  test("parses multi-line grants and ignores comments", () => {
    expect(grants).toHaveLength(4);
    expect(grants[0]).toEqual({ table: "states", columns: ["id", "project_id", "deleted_at"], role: "plane_realtime" });
  });
  test("a quoted column is the plain column", () => {
    expect(parseGrants(`GRANT SELECT (id, "default") ON states TO plane_realtime;`)[0]?.columns).toEqual([
      "id",
      "default",
    ]);
  });
  test("reports a missing column, a missing table and a whole-table grant", () => {
    const errors = checkGrants(grants, classes);
    expect(errors).toHaveLength(3);
    expect(errors.join("\n")).toContain("cycles.wat");
    expect(errors.join("\n")).toContain("table missing_table");
    expect(errors.join("\n")).toContain("whole-table grant");
  });
  test("passes when everything exists", () => {
    expect(checkGrants(grants.slice(0, 1), classes)).toEqual([]);
  });
});
