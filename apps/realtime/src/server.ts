/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Server } from "bun";
import type { Authenticate } from "./auth";
import { type Client, type Hub, sseFrame } from "./hub";
import type { MembershipCache } from "./membership";
import type { HelloData } from "./types";

export type ServerDependencies = {
  port: number;
  pollMs: number;
  authenticate: Authenticate;
  membership: MembershipCache;
  hub: Hub;
  status: { lastPollOk: number };
  pingMs?: number;
};

const encoder = new TextEncoder();

export function startServer(deps: ServerDependencies): Server<undefined> {
  const { authenticate, membership, hub, status } = deps;
  const pingMs = deps.pingMs ?? 20_000;
  const staleAfterMs = Math.max(deps.pollMs * 10, 10_000);

  // Public through the proxy, so it never carries error texts. Those go to the log.
  function health(): Response {
    const ok = Date.now() - status.lastPollOk < staleAfterMs;
    return Response.json({ ok, clients: hub.size, lastPollOk: status.lastPollOk }, { status: ok ? 200 : 503 });
  }

  async function events(request: Request, server: Server<undefined>): Promise<Response> {
    let userId: string | null;
    try {
      userId = await authenticate(request.headers.get("cookie"), request.headers.get("host"));
      // 204 makes EventSource stop retrying; the frontend retries later on its own.
      if (!userId) return new Response(null, { status: 204 });
      await membership.get(userId);
    } catch (error) {
      console.error("cannot open event stream:", error);
      return new Response("unavailable", { status: 503 });
    }
    server.timeout(request, 0);

    let close: (() => void) | undefined;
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
        close = () => {
          clearInterval(ping);
          hub.remove(client);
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
