/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- the fake clock and the stream are driven step by step */

import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { createAuthenticator } from "../src/auth";
import { Hub } from "../src/hub";
import { MembershipCache } from "../src/membership";
import { startServer } from "../src/server";
import { type Scheduler, watchSession } from "../src/session-watch";

/** A clock the test moves by hand; `advance` runs what is due. */
function fakeClock() {
  let now = 0;
  const timers: { at: number; run: () => void; id: number }[] = [];
  let nextId = 0;
  const schedule: Scheduler = (run, ms) => {
    const id = nextId++;
    timers.push({ at: now + ms, run, id });
    return () => {
      const index = timers.findIndex((timer) => timer.id === id);
      if (index >= 0) timers.splice(index, 1);
    };
  };
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > target) break;
      timers.shift();
      now = next.at;
      next.run();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
    now = target;
  };
  return { schedule, advance, pending: () => timers.length, now: () => now };
}

const MINUTE = 60_000;

describe("watchSession", () => {
  function setup(answers: (string | null | Error)[], jitter = 0) {
    const clock = fakeClock();
    const asked: number[] = [];
    let invalid = 0;
    const stop = watchSession({
      authenticate: async () => {
        asked.push(clock.now());
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return next === undefined ? "alice" : next;
      },
      cookie: "session-id=a",
      host: "plane",
      userId: "alice",
      intervalMs: 5 * MINUTE,
      jitter,
      random: () => 0.5,
      schedule: clock.schedule,
      onInvalid: () => invalid++,
    });
    return { clock, asked, stop, invalid: () => invalid };
  }

  test("asks every interval while the session is valid", async () => {
    const { clock, asked, invalid } = setup([]);
    await clock.advance(4 * MINUTE);
    expect(asked).toEqual([]);
    await clock.advance(16 * MINUTE);
    expect(asked).toEqual([5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 20 * MINUTE]);
    expect(invalid()).toBe(0);
  });

  test("closes when Plane says the session is gone, and stops asking", async () => {
    const { clock, asked, invalid } = setup(["alice", null]);
    await clock.advance(30 * MINUTE);
    expect(asked).toHaveLength(2);
    expect(invalid()).toBe(1);
    expect(clock.pending()).toBe(0);
  });

  test("closes when the cookie now belongs to someone else", async () => {
    const { clock, invalid } = setup(["bob"]);
    await clock.advance(5 * MINUTE);
    expect(invalid()).toBe(1);
  });

  test("keeps the stream when the API fails, and asks again later", async () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const { clock, asked, invalid } = setup([
      new Error("connection refused"),
      new Error("auth check answered 502"),
      "alice",
    ]);
    await clock.advance(15 * MINUTE);
    expect(asked).toHaveLength(3);
    expect(invalid()).toBe(0);
    expect(clock.pending()).toBe(1);
    error.mockRestore();
  });

  test("an outage followed by a refusal still closes", async () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const { clock, invalid } = setup([new Error("down"), null]);
    await clock.advance(10 * MINUTE);
    expect(invalid()).toBe(1);
    error.mockRestore();
  });

  test("stop cancels the pending check", async () => {
    const { clock, asked, stop } = setup([]);
    stop();
    await clock.advance(20 * MINUTE);
    expect(asked).toEqual([]);
    expect(clock.pending()).toBe(0);
  });

  test("jitter spreads the checks around the interval", async () => {
    const waits: number[] = [];
    for (const random of [0, 0.5, 1]) {
      watchSession({
        authenticate: async () => "alice",
        cookie: "c",
        host: null,
        userId: "alice",
        intervalMs: 300_000,
        jitter: 0.2,
        random: () => random,
        schedule: (_run, ms) => {
          waits.push(ms);
          return () => {};
        },
        onInvalid: () => {},
      });
    }
    expect(waits).toEqual([240_000, 300_000, 360_000]);
  });

  test("streams that open together do not all check at the same moment", async () => {
    const waits = new Set<number>();
    for (let i = 0; i < 20; i++) {
      watchSession({
        authenticate: async () => "alice",
        cookie: "c",
        host: null,
        userId: "alice",
        intervalMs: 300_000,
        schedule: (_run, ms) => {
          waits.add(ms);
          return () => {};
        },
        onInvalid: () => {},
      });
    }
    expect(waits.size).toBeGreaterThan(10);
    for (const ms of waits) {
      expect(ms).toBeGreaterThanOrEqual(240_000);
      expect(ms).toBeLessThanOrEqual(360_000);
    }
  });
});

describe("an open stream whose session is rechecked", () => {
  const membership = new MembershipCache(async () => ({ projects: new Set(["p1"]), workspaces: new Set(["w1"]) }));
  const hub = new Hub(membership);
  const session = { answer: "alice" as string | null | Error, asked: 0 };
  const clock = fakeClock();
  const server = startServer({
    port: 0,
    pollMs: 1500,
    pingMs: 1_000_000,
    sessionRecheckMs: 5 * MINUTE,
    sessionRandom: () => 0.5,
    sessionSchedule: clock.schedule,
    authenticate: async (cookie) => {
      if (!cookie) return null;
      // The first call opens the stream; later ones are the rechecks.
      if (session.asked++ === 0) return "alice";
      if (session.answer instanceof Error) throw session.answer;
      return session.answer;
    },
    membership,
    hub,
    status: { lastPollOk: Date.now() },
  });
  afterAll(() => server.stop(true));

  async function open() {
    const response = await fetch(`http://127.0.0.1:${server.port}/realtime/events`, {
      headers: { cookie: "session-id=a" },
    });
    const reader = response.body!.getReader();
    await reader.read(); // hello
    return reader;
  }

  test("stays open while Plane is unreachable, and ends when the session is refused", async () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const reader = await open();
    expect(hub.size).toBe(1);

    session.answer = new Error("auth check answered 503");
    await clock.advance(5 * MINUTE);
    expect(hub.size).toBe(1);

    session.answer = null;
    await clock.advance(5 * MINUTE);
    const result = await Promise.race([reader.read(), Bun.sleep(1000).then(() => "still open" as const)]);
    expect(result).not.toBe("still open");
    expect((result as ReadableStreamReadResult<Uint8Array>).done).toBe(true);
    for (let i = 0; i < 100 && hub.size; i++) await Bun.sleep(10);
    expect(hub.size).toBe(0);
    expect(clock.pending()).toBe(0);
    error.mockRestore();
  });
});

describe("the authenticator under rechecks", () => {
  test("a recheck after the cache expired asks Plane again; an error is not cached", async () => {
    let now = 0;
    const answers: (Response | Error)[] = [
      Response.json({ id: "alice" }),
      new Response(null, { status: 502 }),
      new Response(null, { status: 401 }),
    ];
    let calls = 0;
    const authenticate = createAuthenticator({
      apiUrl: "http://api:8000",
      clock: () => now,
      fetch: async () => {
        calls++;
        const next = answers.shift()!;
        if (next instanceof Error) throw next;
        return next;
      },
    });
    expect(await authenticate("c", null)).toBe("alice");
    now = 5 * MINUTE;
    await expect(authenticate("c", null)).rejects.toThrow("502");
    expect(await authenticate("c", null)).toBeNull();
    expect(calls).toBe(3);
  });
});
