/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ChangeRow, SourceTable } from "../src/types";

export function row(table: SourceTable, values: Partial<ChangeRow> = {}): ChangeRow {
  return {
    table,
    id: `${table}-1`,
    ts: 1_000_000n,
    workspaceId: "w1",
    projectId: "p1",
    actorId: "alice",
    issueId: null,
    field: null,
    oldIdentifier: null,
    newIdentifier: null,
    userId: null,
    entityId: null,
    parentId: null,
    ...values,
  };
}
