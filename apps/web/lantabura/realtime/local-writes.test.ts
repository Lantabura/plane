/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { LocalWriteLog } from "./local-writes";

describe("LocalWriteLog", () => {
  it("remembers the last write per work item", () => {
    const log = new LocalWriteLog();
    log.mark("a", ["state_id"], 10);
    log.mark("b", ["name"], 20);
    expect(log.lastWriteAt("a")).toBe(10);
    expect(log.latestWriteAt()).toBe(20);
    expect(log.lastWriteAt("c")).toBeUndefined();
  });

  it("ignores values the store only derives while reading", () => {
    const log = new LocalWriteLog();
    log.mark("a", ["sub_issues_count"], 10);
    expect(log.lastWriteAt("a")).toBeUndefined();
  });
});
