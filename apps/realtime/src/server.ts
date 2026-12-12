/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Server } from "bun";
import type { Authenticate } from "./auth";
import { type Client, type Hub, sseFrame } from "./hub";
import type { MembershipCache } from "./membership";
import { type Scheduler, watchSession } from "./session-watch";
import type { HelloData } from "./types";

export type ServerDependencies = {
  port: number;
  pollMs: number;
  authenticate: Authenticate;
  membership: MembershipCache;
  hub: Hub;
  status: { lastPollOk: number; lastPollMs?: number; avgPollMs?: number; maxPollMs?: number };
  pingMs?: number;
  /** How often an open stream's session is checked again. 0 turns it off. */
  sessionRecheckMs?: number;
  /** For tests: the timers and randomness of the recheck. */
  sessionSchedule?: Scheduler;
  sessionRandom?: () => number;
};

const encoder = new TextEncoder();

export function startServer(deps: ServerDependencies): Server<undefined> {
  const { authenticate, membership, hub, status } = deps;
  const pingMs = deps.pingMs ?? 20_000;
  const recheckMs = deps.sessionRecheckMs ?? 300_000;
  const staleAfterMs = Math.max(deps.pollMs * 10, 10_000);

  // Public through the proxy, so it never carries error texts. Those go to the log.
  function health(): Response {
    const ok = Date.now() - status.lastPollOk < staleAfterMs;
    const body = {
      ok,
      clients: hub.size,
      lastPollOk: status.lastPollOk,
      lastPollMs: status.lastPollMs,
      avgPollMs: status.avgPollMs,
      maxPollMs: status.maxPollMs,
    };
    return Response.json(body, { status: ok ? 200 : 503 });
  }

  async function events(request: Request, server: Server<undefined>): Promise<Response> {
    const cookie = request.headers.get("cookie");
    const host = request.headers.get("host");
    let userId: string | null;
    try {
      userId = await authenticate(cookie, host);
      // 204 makes EventSource stop retrying; the frontend retries later on its own.
      if (!userId) return new Response(null, { status: 204 });
      await membership.get(userId);
    } catch (error) {
      console.error("cannot open event stream:", error);
      return new Response("unavailable", { status: 503 });
    }
    server.timeout(request, 0);

    let close: (() => void) | undefined;
    let end: (() => void) | undefined;
    const stream = new ReadableStream({
      start(controller) {
        const client: Client = {
          userId,
          send(frame) {
            try {
              controller.enqueue(encoder.encode(frame));
            } catch {
              close?.();
            }
          },
        };
        // Comment lines keep Cloudflare (100 s idle limit) and proxies from closing the stream.
        const ping = setInterval(() => client.send(": ping\n\n"), pingMs);
        const stopWatching =
          recheckMs > 0
            ? watchSession({
                authenticate,
                cookie,
                host,
                userId,
                intervalMs: recheckMs,
                random: deps.sessionRandom,
                schedule: deps.sessionSchedule,
                onInvalid: () => end?.(),
              })
            : () => {};
        close = () => {
          clearInterval(ping);
          stopWatching();
          hub.remove(client);
        };
        // The browser's EventSource reconnects after the close, and is told 204 when the session is gone.
        end = () => {
          close?.();
          try {
            controller.close();
          } catch {
            // already closed by the client
          }
        };
        const hello: HelloData = { v: 1, me: userId, server_time: new Date().toISOString() };
        client.send(`retry: 5000\n${sseFrame("hello", hello)}`);
        hub.add(client);
      },
      cancel() {
        close?.();
      },
    });
    request.signal.addEventListener("abort", () => close?.());

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      },
    });
  }

  return Bun.serve({
    port: deps.port,
    idleTimeout: 0,
    async fetch(request, server) {
      // Reached as /realtime/... through Plane's proxy; the bare path serves the healthcheck.
      const path = new URL(request.url).pathname.replace(/^\/realtime(?=\/)/, "");
      if (request.method === "GET" && path === "/health") return health();
      if (request.method === "GET" && path === "/events") return events(request, server);
      return new Response("not found", { status: 404 });
    },
  });
}
