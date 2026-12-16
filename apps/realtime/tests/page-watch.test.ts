/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import { groupRows } from "../src/grouping";
import { pageRow } from "../src/page-watch";

const entry = (checksum: string) => ({ key: "g1:p1", projectId: "p1", workspaceId: "w1", checksum });

describe("pageRow", () => {
  test("a public page goes to the project", () => {
    const row = pageRow(entry("0|owner|abc"), "0|owner|old", "bob", 5n);
    expect(row).toMatchObject({ table: "pages", id: "g1", projectId: "p1", actorId: "bob", userId: null, ts: 5n });
  });

  test("a private page goes to its owner alone, also when it is new", () => {
    expect(pageRow(entry("1|owner|abc"), "1|owner|old", "owner", 1n).userId).toBe("owner");
    expect(pageRow(entry("1|owner|abc"), undefined, "owner", 1n).userId).toBe("owner");
  });

  test("a page that just turned private is told to the project once, so it leaves the other lists", () => {
    expect(pageRow(entry("1|owner|abc"), "0|owner|abc", "owner", 1n).userId).toBeNull();
  });
});

describe("page deliveries", () => {
  test("public pages go to the project, private ones to the owner, as page events of that project", () => {
    const deliveries = groupRows([
      pageRow(entry("0|owner|a"), "0|owner|b", "bob", 1n),
      pageRow({ ...entry("1|owner|a"), key: "g2:p1" }, "1|owner|b", "owner", 1n),
    ]);
    expect(deliveries).toEqual([
      { to: { project: "p1" }, event: "entity", data: { v: 1, w: "w1", p: "p1", e: "page", ids: ["g1"], a: ["bob"] } },
      {
        to: { user: "owner" },
        event: "entity",
        data: { v: 1, w: "w1", p: "p1", e: "page", ids: ["g2"], a: ["owner"] },
      },
    ]);
  });
});
