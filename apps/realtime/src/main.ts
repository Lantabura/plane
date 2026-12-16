/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { createAuthenticator } from "./auth";
import { PollingChangeSource } from "./change-source";
import { createDatabase } from "./db";
import { Hub } from "./hub";
import { MembershipCache } from "./membership";
import { ParentIndex } from "./parents";
import { startServer } from "./server";

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

const port = positiveInteger("PORT", 3000);
const pollMs = positiveInteger("POLL_MS", 1500);
const sessionRecheckMs = positiveInteger("SESSION_RECHECK_MS", 300_000);
const slowPollMs = positiveInteger("SLOW_POLL_MS", 500);
const apiUrl = process.env.PLANE_API_URL || "http://api:8000";
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");

const database = createDatabase(databaseUrl);
const parents = new ParentIndex();
const source = new PollingChangeSource(parents.preload(database, database.parents), {
  pollMs,
  members: database.members,
  checksums: database.checksums,
  slowPollMs,
});
const membership = new MembershipCache((userId) => database.accessFor(userId));
const hub = new Hub(membership);

const server = startServer({
  port,
  pollMs,
  authenticate: createAuthenticator({ apiUrl }),
  membership,
  hub,
  status: source,
  sessionRecheckMs,
});
source.start(
  (rows) => hub.publish(parents.annotate(rows)),
  (reason) => hub.resync(reason)
);

console.log(`plane-realtime listening on :${server.port}, polling every ${pollMs} ms`);

// As PID 1 in a container, the process ignores signals it does not handle.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
