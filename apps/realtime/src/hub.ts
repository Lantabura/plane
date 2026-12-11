/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- one client at a time keeps each client's events in order */

import { groupRows } from "./grouping";
import { canReceive, type MembershipCache } from "./membership";
import type { ChangeRow, ResyncData } from "./types";

export type Client = { userId: string; send(frame: string): void };

export function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** The connected browsers, and who gets which event. */
export class Hub {
  private readonly clients = new Set<Client>();
  private readonly membership: MembershipCache;

  constructor(membership: MembershipCache) {
    this.membership = membership;
  }

  get size(): number {
    return this.clients.size;
  }

  add(client: Client): void {
    this.clients.add(client);
  }

  remove(client: Client): void {
    this.clients.delete(client);
  }

  async publish(rows: ChangeRow[]): Promise<void> {
    this.membership.invalidate(rows);
    if (!this.clients.size) return;
    for (const { to, event, data } of groupRows(rows)) {
      const frame = sseFrame(event, data);
      for (const client of this.clients) {
        // Notifications are addressed to one user and need no membership lookup.
        if ("user" in to) {
          if (to.user === client.userId) client.send(frame);
          continue;
        }
        const access = await this.membership.get(client.userId);
        if (canReceive(client.userId, access, to)) client.send(frame);
      }
    }
  }

  resync(reason: string): void {
    const data: ResyncData = { v: 1, reason };
    const frame = sseFrame("resync", data);
    for (const client of this.clients) client.send(frame);
  }
}
