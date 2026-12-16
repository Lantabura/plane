/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { Hub } from "../src/hub";
import { type Access, MembershipCache } from "../src/membership";
import { row } from "./helpers";

const access = (projects: string[], workspaces: string[] = ["w1"]): Access => ({
  projects: new Set(projects),
  workspaces: new Set(workspaces),
});

function setup(initial: Record<string, Access>) {
  const members = { ...initial };
  const state = { now: 0, failing: false, loads: 0 };
  const cache = new MembershipCache(
    async (userId) => {
      state.loads++;
      if (state.failing) throw new Error("database down");
      return members[userId] ?? access([], []);
    },
    60_000,
    () => state.now
  );
  return { members, state, cache };
}

async function connect(hub: Hub, cache: MembershipCache, userId: string) {
  const events: string[] = [];
  await cache.get(userId);
  hub.add({ userId, send: (frame) => events.push(frame.split("\n")[0].slice("event: ".length)) });
  return events;
}

describe("Hub recipients", () => {
  test("project events reach project members, workspace events workspace members, notifications one user", async () => {
    const { cache } = setup({
      alice: access(["p1"]),
      bob: access([]),
      eve: access([], ["w2"]),
    });
    const hub = new Hub(cache);
    const alice = await connect(hub, cache, "alice");
    const bob = await connect(hub, cache, "bob");
    const eve = await connect(hub, cache, "eve");

    await hub.publish([
      row("issues", { id: "i1" }),
      row("states", { id: "s1" }),
      row("projects", { id: "p9", projectId: "p9" }),
      row("notifications", { userId: "bob" }),
    ]);

    expect(alice).toEqual(["entity", "entity", "issue"]);
    expect(bob).toEqual(["entity", "notification"]);
    expect(eve).toEqual([]);
  });

  test("a membership change applies to the batch that carries it", async () => {
    const { cache, members } = setup({ bob: access([]), carol: access(["p1"]) });
    const hub = new Hub(cache);
    const bob = await connect(hub, cache, "bob");
    const carol = await connect(hub, cache, "carol");

    members.bob = access(["p1"]);
    members.carol = access([]);
    await hub.publish([
      row("project_members", { id: "m1", userId: "bob" }),
      row("project_members", { id: "m2", userId: "carol" }),
      row("issues", { id: "i1" }),
    ]);

    // the last entity event is each user's own project list (e: "project"), which reaches a removed member too
    expect(bob).toEqual(["entity", "issue", "entity"]);
    expect(carol).toEqual(["entity"]);
  });

  test("resync reaches every client, and a removed client gets nothing", async () => {
    const { cache } = setup({ alice: access([]) });
    const hub = new Hub(cache);
    const events: string[] = [];
    const client = { userId: "alice", send: (frame: string) => events.push(frame) };
    hub.add(client);
    hub.resync("database unavailable");
    hub.remove(client);
    hub.resync("again");

    expect(events).toEqual(['event: resync\ndata: {"v":1,"reason":"database unavailable"}\n\n']);
  });
});

describe("MembershipCache", () => {
  test("caches for the TTL and keeps the old answer when a reload fails", async () => {
    const { cache, members, state } = setup({ alice: access(["p1"]) });
    expect((await cache.get("alice")).projects.has("p1")).toBe(true);
    members.alice = access(["p2"]);
    state.now = 59_000;
    expect((await cache.get("alice")).projects.has("p1")).toBe(true);
    expect(state.loads).toBe(1);

    state.now = 60_000;
    state.failing = true;
    expect((await cache.get("alice")).projects.has("p1")).toBe(true);
    state.failing = false;
    expect((await cache.get("alice")).projects.has("p2")).toBe(true);
  });

  test("fails when there is nothing to fall back on", async () => {
    const { cache, state } = setup({});
    state.failing = true;
    await expect(cache.get("alice")).rejects.toThrow("database down");
  });
});
