/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import {
  parseEntityEvent,
  parseHelloEvent,
  parseIssueEvent,
  parseNotificationEvent,
  parseResyncEvent,
} from "./contract";

const json = (value: object) => JSON.stringify(value);

describe("realtime event contract", () => {
  it("parses every event type", () => {
    expect(parseHelloEvent(json({ v: 1, me: "u1", server_time: "2026-01-01T00:00:00Z" }))?.me).toBe("u1");
    expect(parseNotificationEvent(json({ v: 1, w: "w1" }))).toEqual({ v: 1, w: "w1" });
    expect(parseResyncEvent(json({ v: 1, reason: "gap" }))?.reason).toBe("gap");
    expect(parseEntityEvent(json({ v: 1, w: "w1", p: null, e: "project", ids: ["p1"], a: [null] }))).toEqual({
      v: 1,
      w: "w1",
      p: null,
      e: "project",
      ids: ["p1"],
      a: [null],
    });
    expect(
      parseIssueEvent(json({ v: 1, w: "w1", p: "p1", items: [{ i: "i1", a: ["u1", null], t: ["props", "links"] }] }))
    ).toEqual({ v: 1, w: "w1", p: "p1", items: [{ i: "i1", a: ["u1", null], t: ["props", "links"] }] });
  });

  it("rejects other versions and broken payloads", () => {
    expect(parseNotificationEvent(json({ v: 2, w: "w1" }))).toBeUndefined();
    expect(parseNotificationEvent("not json")).toBeUndefined();
    expect(parseNotificationEvent(undefined)).toBeUndefined();
    expect(parseHelloEvent(json({ v: 1 }))).toBeUndefined();
    expect(parseIssueEvent(json({ v: 1, w: "w1", p: "p1", items: [] }))).toBeUndefined();
    expect(parseIssueEvent(json({ v: 1, w: "w1", p: "p1", items: [{ a: [] }] }))).toBeUndefined();
  });

  it("refreshes the common parts when it only gets unknown topics", () => {
    const event = parseIssueEvent(json({ v: 1, w: "w1", p: "p1", items: [{ i: "i1", a: ["u1"], t: ["future"] }] }));
    expect(event?.items[0].t).toEqual(["props", "activity"]);
  });
});
