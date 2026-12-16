/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pages are watched through a checksum per (page, project), not through `updated_at`: archiving sets the date
// column `archived_at` with raw SQL and leaves `updated_at` alone, while every saved description moves it.
// The checksum covers what a list or an open page shows apart from the content (name, access, lock, archive,
// parent, owner, deletes); the content itself is collaborative through the upstream `live` server.
import { changeRow, type Checksum } from "./checksum-watch";
import type { ChangeRow } from "./types";

/** `pages.access`: 0 public, 1 private. */
const PUBLIC = "0";

/** The checksum as the query builds it: `<access>|<owner id>|<md5 of the other columns>`. */
export function parsePageChecksum(checksum: string) {
  const [access = "", owner = ""] = checksum.split("|");
  return { access, owner };
}

/** The key as the query builds it: `<page id>:<project id>`. */
export function pageIdOf(key: string) {
  return key.split(":")[0];
}

/**
 * The row to report for a changed page. A private page goes to its owner alone, except when it was public
 * until now: then the project hears of it once, so that the page leaves everyone else's list.
 */
export function pageRow(
  entry: Checksum,
  previous: string | undefined,
  actorId: string | null,
  nowUs: bigint
): ChangeRow {
  const { access, owner } = parsePageChecksum(entry.checksum);
  const wasPublic = previous !== undefined && parsePageChecksum(previous).access === PUBLIC;
  const ownerOnly = access !== PUBLIC && !wasPublic && owner !== "";
  return changeRow({
    table: "pages",
    id: pageIdOf(entry.key),
    ts: nowUs,
    workspaceId: entry.workspaceId,
    projectId: entry.projectId,
    actorId,
    userId: ownerOnly ? owner : null,
  });
}
