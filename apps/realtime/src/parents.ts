/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ChangeReader } from "./change-source";
import type { ChangeRow } from "./types";

/** `[issueId, parentId]` of every work item that has a parent. */
export type LoadParents = () => Promise<[string, string][]>;

/**
 * Remembers each sub work item's parent. An `issues` row only holds the current one, and the parent it
 * was moved away from must refresh its list too.
 */
export class ParentIndex {
  private readonly parents = new Map<string, string>();
  private isLoaded = false;

  /** A reader that fills the index before the first poll. A failed load is retried with the next one. */
  preload(reader: ChangeReader, load: LoadParents): ChangeReader {
    return {
      now: () => reader.now(),
      changesSince: async (sinceUs) => {
        if (!this.isLoaded) {
          for (const [issueId, parentId] of await load()) this.parents.set(issueId, parentId);
          this.isLoaded = true;
        }
        return reader.changesSince(sinceUs);
      },
    };
  }

  /** Adds the previous parent to `issues` rows. Call once per batch, with rows not seen before. */
  annotate(rows: ChangeRow[]): ChangeRow[] {
    return rows.map((row) => {
      if (row.table !== "issues") return row;
      const previous = this.parents.get(row.id);
      if (row.parentId) this.parents.set(row.id, row.parentId);
      else this.parents.delete(row.id);
      return previous && previous !== row.parentId ? { ...row, previousParentId: previous } : row;
    });
  }
}
