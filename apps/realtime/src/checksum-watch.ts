/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- one changed key at a time */

import type { ChangeRow } from "./types";

export type Checksum = { key: string; workspaceId: string; projectId: string; checksum: string };

/** Rows Plane changes without moving `updated_at` (`bulk_update`, `QuerySet.update`), seen through a checksum. */
export interface ChecksumReader {
  /** Shown in the log when a check fails. */
  readonly name: string;
  /** One checksum per key (a project, an estimate) over the rows that matter. */
  checksums(): Promise<Checksum[]>;
  /**
   * The rows to report for a key whose checksum changed. May throw: the key is then tried again.
   * @param previous the key's checksum of the last check; undefined for a new key
   */
  rowsFor(entry: Checksum, nowUs: bigint, previous: string | undefined): Promise<ChangeRow[]>;
}

/**
 * Compares each key's checksum with the one of the last check and reports the rows of a changed key
 * like the timestamp path would, so they share its entity events.
 */
export class ChecksumWatcher {
  private known: Map<string, string> | null = null;
  private polls = 0;
  private lastError = "";

  constructor(
    private readonly reader: ChecksumReader,
    private readonly everyPolls = 1
  ) {}

  /** The first call only records. Never throws: a failing check must not stop the main poll. */
  async check(nowUs: bigint): Promise<ChangeRow[]> {
    if (this.polls++ % this.everyPolls !== 0) return [];
    try {
      const rows = await this.compare(nowUs);
      if (this.lastError) console.log(`${this.reader.name} check recovered`);
      this.lastError = "";
      return rows;
    } catch (error) {
      const message = String(error);
      if (message !== this.lastError) console.log(`${this.reader.name} check failed:`, error);
      this.lastError = message;
      return [];
    }
  }

  private async compare(nowUs: bigint): Promise<ChangeRow[]> {
    const current = await this.reader.checksums();
    if (!this.known) {
      this.known = new Map(current.map((entry) => [entry.key, entry.checksum]));
      return [];
    }

    const known = this.known;
    const rows: ChangeRow[] = [];
    const seen = new Set<string>();
    for (const entry of current) {
      seen.add(entry.key);
      if (known.get(entry.key) === entry.checksum) continue;
      let changed: ChangeRow[];
      try {
        changed = await this.reader.rowsFor(entry, nowUs, known.get(entry.key));
      } catch (error) {
        // Keep the old checksum so the next check tries this key again.
        console.log(`${this.reader.name} rows unavailable:`, error);
        continue;
      }
      known.set(entry.key, entry.checksum);
      rows.push(...changed);
    }
    // A key whose rows are all gone has nothing left to tell; its delete has a timestamp.
    for (const key of known.keys()) if (!seen.has(key)) known.delete(key);
    return rows;
  }
}

export function changeRow(
  values: Pick<ChangeRow, "table" | "id" | "ts" | "workspaceId" | "projectId"> & Partial<ChangeRow>
): ChangeRow {
  return {
    actorId: null,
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
