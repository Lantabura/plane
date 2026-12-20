/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssueServiceType } from "@plane/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { previewOnClick } from "./click";
import { closeAttachmentPreview, getPreviewTarget } from "./state";

const target = { issueId: "i1", attachmentId: "a1", serviceType: "issues" as TIssueServiceType };
const click = (over: object = {}) => ({
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  preventDefault: vi.fn(),
  ...over,
});

afterEach(() => closeAttachmentPreview());

describe("previewOnClick", () => {
  it("opens the preview on a plain click and stops the link from navigating", () => {
    const event = click();
    previewOnClick(target)(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(getPreviewTarget()).toEqual(target);
  });

  it("leaves a modified or middle click to the browser", () => {
    for (const over of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      const event = click(over);
      previewOnClick(target)(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(getPreviewTarget()).toBeNull();
    }
  });
});
