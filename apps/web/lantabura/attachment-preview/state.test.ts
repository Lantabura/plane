/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { TIssueServiceType } from "@plane/types";
import { closeAttachmentPreview, getPreviewTarget, openAttachmentPreview, subscribePreview } from "./state";

const target = (attachmentId: string) => ({ issueId: "i1", attachmentId, serviceType: "issues" as TIssueServiceType });

afterEach(() => closeAttachmentPreview());

describe("attachment preview state", () => {
  it("is closed at first", () => {
    expect(getPreviewTarget()).toBeNull();
  });

  it("opens, moves to another attachment and closes", () => {
    openAttachmentPreview(target("a1"));
    expect(getPreviewTarget()).toEqual(target("a1"));
    openAttachmentPreview(target("a2"));
    expect(getPreviewTarget()?.attachmentId).toBe("a2");
    closeAttachmentPreview();
    expect(getPreviewTarget()).toBeNull();
  });

  it("tells the subscribers, once per change, until they unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePreview(listener);
    openAttachmentPreview(target("a1"));
    openAttachmentPreview(target("a1"));
    closeAttachmentPreview();
    closeAttachmentPreview();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    openAttachmentPreview(target("a1"));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
