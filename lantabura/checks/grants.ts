/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Usage: bun run lantabura/checks/grants.ts
//
// Every table and column in apps/realtime/sql/grants.sql exists in the Django models under
// apps/api/plane/db/models/ (db_table, ForeignKey `x` -> column `x_id`, inherited base fields such as
// id, created_at, updated_at, created_by_id, updated_by_id, deleted_at, project_id, workspace_id).
// A missing column makes every poll of apps/realtime fail, so any miss is an error.
// The migrations are not read: the models are what `makemigrations` turns into the schema.

import { readdirSync } from "node:fs";
import { abs, finish, newReport, read } from "./lib/common";
import { checkGrants, parseGrants } from "./lib/grants";
import { parseModelClasses } from "./lib/models";

const MODELS_DIR = "apps/api/plane/db/models";
const files = [
  ...readdirSync(abs(MODELS_DIR))
    .filter((f) => f.endsWith(".py"))
    .map((f) => `${MODELS_DIR}/${f}`),
  "apps/api/plane/db/mixins.py",
];
const classes = files.flatMap((f) => parseModelClasses(f, read(f)));
const grants = parseGrants(read("apps/realtime/sql/grants.sql"));

const report = newReport();
if (grants.length === 0)
  report.errors.push("no GRANT statement found in apps/realtime/sql/grants.sql (parser or file changed)");
if (classes.length === 0) report.errors.push(`no model class found under ${MODELS_DIR} (parser or layout changed)`);
report.errors.push(...checkGrants(grants, classes));

const columns = grants.reduce((n, g) => n + g.columns.length, 0);
finish(
  "grants",
  `${grants.length} grants, ${columns} columns exist in the Django models (${classes.length} classes read)`,
  report
);
