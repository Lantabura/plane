/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import type { TIssue } from "@plane/types";
import {
  applyDescription,
  getDescriptionEditorState,
  pendingDescriptions,
  registerDescriptionEditor,
  setPendingDescription,
} from "./description";

describe("description editors", () => {
  const editor = (busy: boolean) => ({ isBusy: () => busy, getHtml: () => "<p>x</p>", replace: vi.fn() });

  it("is busy when any mounted editor is, and forgets notices with the last one", () => {
    const offA = registerDescriptionEditor("a", editor(false));
    const offB = registerDescriptionEditor("a", editor(true));
    expect(getDescriptionEditorState("a")).toEqual({ isBusy: true, html: "<p>x</p>" });
    setPendingDescription("a", { html: "<p>y</p>", actorId: "u" });
    offB();
    expect(pendingDescriptions.has("a")).toBe(true);
    offA();
    expect(pendingDescriptions.has("a")).toBe(false);
    expect(getDescriptionEditorState("a")).toEqual({ isBusy: false, html: undefined });
  });

  it("replaces editor content and the stored description", () => {
    const mounted = editor(false);
    const off = registerDescriptionEditor("a", mounted);
    const issuesMap = { a: { id: "a" } as TIssue };
    const addIssue = vi.fn();
    applyDescription({ issuesMap, addIssue }, "a", "<p>new</p>");
    expect(mounted.replace).toHaveBeenCalledWith("<p>new</p>");
    expect(addIssue).toHaveBeenCalledWith([{ id: "a", description_html: "<p>new</p>" }]);
    off();
  });
});
