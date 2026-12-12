/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- a stream is read chunk by chunk */

import { afterAll, describe, expect, test } from "bun:test";
import { createAuthenticator } from "../src/auth";
import { Hub } from "../src/hub";
import { MembershipCache } from "../src/membership";
import { startServer } from "../src/server";
import { row } from "./helpers";

describe("createAuthenticator", () => {
  function setup(responses: (Response | Error)[]) {
    let calls = 0;
    const authenticate = createAuthenticator({
      apiUrl: "http://api:8000/",
      fetch: async (url) => {
        expect(url).toBe("http://api:8000/api/users/me/");
        calls++;
        const next = responses.shift();
        if (!next || next instanceof Error) throw next ?? new Error("unexpected call");
        return next;
      },
    });
    return { authenticate, calls: () => calls };
  }

  test("caches the user and a refusal per cookie", async () => {
    const { authenticate, calls } = setup([Response.json({ id: "alice" }), new Response(null, { status: 401 })]);
    expect(await authenticate("session-id=a", "plane")).toBe("alice");
    expect(await authenticate("session-id=a", "plane")).toBe("alice");
    expect(await authenticate("session-id=old", "plane")).toBeNull();
    expect(await authenticate("session-id=old", "plane")).toBeNull();
    expect(calls()).toBe(2);
  });

  test("does not ask without a cookie", async () => {
    const { authenticate, calls } = setup([]);
    expect(await authenticate(null, "plane")).toBeNull();
    expect(calls()).toBe(0);
  });

  test("does not cache transport or server errors", async () => {
    const { authenticate } = setup([
      new Error("connection refused"),
      new Response(null, { status: 502 }),
      Response.json({ id: "alice" }),
    ]);
    await expect(authenticate("session-id=a", null)).rejects.toThrow("connection refused");
    await expect(authenticate("session-id=a", null)).rejects.toThrow("502");
    expect(await authenticate("session-id=a", null)).toBe("alice");
  });
});

describe("HTTP", () => {
  const membership = new MembershipCache(async () => ({
    projects: new Set(["p1"]),
    workspaces: new Set(["w1"]),
  }));
  const hub = new Hub(membership);
  const status = { lastPollOk: Date.now(), lastPollMs: 12.3, avgPollMs: 8.5, maxPollMs: 95 };
  const server = startServer({
    port: 0,
    pollMs: 1500,
    pingMs: 20,
    authenticate: async (cookie) => (cookie === "session-id=a" ? "alice" : null),
    membership,
    hub,
    status,
  });
  const url = (path: string) => `http://127.0.0.1:${server.port}${path}`;
  afterAll(() => server.stop(true));

  test("health answers 200 while polling works and 503 when it stops", async () => {
    const healthy = await fetch(url("/realtime/health"));
    expect(healthy.status).toBe(200);
    // no error text: the endpoint is public
    expect(await healthy.json()).toEqual({
      ok: true,
      clients: 0,
      lastPollOk: status.lastPollOk,
      lastPollMs: 12.3,
      avgPollMs: 8.5,
      maxPollMs: 95,
    });
    status.lastPollOk = 0;
    expect((await fetch(url("/health"))).status).toBe(503);
  });

  test("the old reload script is gone", async () => {
    expect((await fetch(url("/realtime/client.js"))).status).toBe(404);
  });

  test("events answers 204 when not logged in", async () => {
    expect((await fetch(url("/realtime/events"))).status).toBe(204);
  });

  test("streams hello, pings and events", async () => {
    const abort = new AbortController();
    const response = await fetch(url("/realtime/events"), {
      headers: { cookie: "session-id=a" },
      signal: abort.signal,
    });
    expect(response.headers.get("content-type")).toStartWith("text/event-stream");

    const reader = response.body!.getReader();
    let received = "";
    const until = async (text: string) => {
      while (!received.includes(text)) {
        const { value, done } = await reader.read();
        if (done) throw new Error("stream ended");
        received += new TextDecoder().decode(value);
      }
    };

    await until(": ping\n\n");
    expect(received).toMatch(/^retry: 5000\nevent: hello\ndata: \{"v":1,"me":"alice","server_time":"[^"]+Z"\}\n\n/);
    await hub.publish([row("issues", { id: "i1" })]);
    await until('event: issue\ndata: {"v":1,"w":"w1","p":"p1","items":[{"i":"i1","a":["alice"],"t":["props"]}]}\n\n');

    abort.abort();
    for (let i = 0; i < 100 && hub.size; i++) await Bun.sleep(10);
    expect(hub.size).toBe(0);
  });
});
