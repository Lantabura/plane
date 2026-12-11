/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- a stream is read chunk by chunk */

// The real output of this server, read by the real parser of the web app. Both files have no imports
// besides each other, so they run here without the web app's dependencies.
import { afterAll, describe, expect, test } from "bun:test";
import { RealtimeConnection, type TEventSourceLike } from "../../web/lantabura/realtime/connection";
import { Hub } from "../src/hub";
import { MembershipCache } from "../src/membership";
import { startServer } from "../src/server";
import { row } from "./helpers";

const membership = new MembershipCache(async () => ({ projects: new Set(["p1"]), workspaces: new Set(["w1"]) }));
const hub = new Hub(membership);
const server = startServer({
  port: 0,
  pollMs: 1500,
  authenticate: async (cookie) => {
    if (cookie === "down") throw new Error("api unreachable");
    return cookie ? "alice" : null;
  },
  membership,
  hub,
  status: { lastPollOk: Date.now() },
});
const url = `http://127.0.0.1:${server.port}/realtime/events`;
afterAll(() => server.stop(true));

type Listener = (event: MessageEvent) => void;

class RecordingSource implements TEventSourceLike {
  readyState = 0;
  readonly listeners = new Map<string, Listener>();
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, listener);
  }
  close() {}
}

const connect = () => {
  const source = new RecordingSource();
  const received: [string, unknown][] = [];
  const record = (type: string) => (event: unknown) => void received.push([type, event]);
  new RealtimeConnection(
    {
      onHello: record("hello"),
      onIssue: record("issue"),
      onNotification: record("notification"),
      onEntity: record("entity"),
      onCatchUp: record("catch-up"),
    },
    () => source
  ).start();
  return { source, received };
};

describe("web parser against server output", () => {
  test("accepts every event the server sends, null actors and a project without id included", async () => {
    const abort = new AbortController();
    const response = await fetch(url, { headers: { cookie: "a" }, signal: abort.signal });
    const reader = response.body!.getReader();
    let text = "";
    const read = async (frames: number) => {
      while ((text.match(/^event: /gm)?.length ?? 0) < frames) {
        const { value, done } = await reader.read();
        if (done) throw new Error("stream ended");
        text += new TextDecoder().decode(value);
      }
    };

    await read(1);
    await hub.publish([
      row("issues", { id: "i1", actorId: null, parentId: "parent" }),
      row("projects", { id: "p9", projectId: "p9" }),
      row("states", { id: "s1", actorId: null }),
      row("notifications", { userId: "alice" }),
    ]);
    hub.resync("database unavailable");
    await read(6);
    abort.abort();

    const { source, received } = connect();
    for (const frame of text.split("\n\n")) {
      const type = /^event: (.*)$/m.exec(frame)?.[1];
      const data = /^data: (.*)$/m.exec(frame)?.[1];
      if (type) source.listeners.get(type)?.({ data } as MessageEvent);
    }

    expect(received.map(([type]) => type)).toEqual(["hello", "entity", "entity", "issue", "notification", "catch-up"]);
    expect(received[1][1]).toEqual({ v: 1, w: "w1", p: null, e: "project", ids: ["p9"], a: ["alice"] });
    expect(received[2][1]).toEqual({ v: 1, w: "w1", p: "p1", e: "state", ids: ["s1"], a: [null] });
    expect(received[3][1]).toEqual({
      v: 1,
      w: "w1",
      p: "p1",
      items: [
        { i: "i1", a: [null], t: ["props"] },
        { i: "parent", a: [null], t: ["sub_issues"] },
      ],
    });
    expect(received[5][1]).toBe("database unavailable");
  });

  test("answers 204 or 503 without a stream, which a browser treats as closed", async () => {
    expect((await fetch(url)).status).toBe(204);
    const unavailable = await fetch(url, { headers: { cookie: "down" } });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("content-type")).not.toStartWith("text/event-stream");
  });
});
