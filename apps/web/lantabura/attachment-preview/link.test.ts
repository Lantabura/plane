/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { isPlainLeftClick, openLinkedAttachment, parseAttachmentLink } from "./link";

const ORIGIN = "https://plane.example.com";
const PROJECT = "11111111-1111-4111-8111-111111111111";
const ISSUE = "22222222-2222-4222-8222-222222222222";
const ATTACHMENT = "abcdef33-3333-4333-8333-333333333333";
const PATH = `/api/assets/v2/workspaces/my-team_1/projects/${PROJECT}/issues/${ISSUE}/attachments/${ATTACHMENT}/`;
const LINK = { workspaceSlug: "my-team_1", projectId: PROJECT, issueId: ISSUE, attachmentId: ATTACHMENT };

describe("parseAttachmentLink", () => {
  it("reads an attachment URL of this origin, absolute or relative", () => {
    expect(parseAttachmentLink(`${ORIGIN}${PATH}`, ORIGIN)).toEqual(LINK);
    expect(parseAttachmentLink(PATH, ORIGIN)).toEqual(LINK);
  });

  it("takes a missing slash, a query, a hash and upper case ids", () => {
    expect(parseAttachmentLink(`${ORIGIN}${PATH.slice(0, -1)}?a=1#b`, ORIGIN)).toEqual(LINK);
    expect(parseAttachmentLink(PATH.replace(ATTACHMENT, ATTACHMENT.toUpperCase()), ORIGIN)).toEqual(LINK);
  });

  it("takes the API's own origin, with or without a base path", () => {
    expect(parseAttachmentLink(`http://localhost:8000${PATH}`, ORIGIN, "http://localhost:8000")).toEqual(LINK);
    expect(parseAttachmentLink(`https://api.example.com/v${PATH}`, ORIGIN, "https://api.example.com/v/")).toEqual(LINK);
  });

  it("refuses the same path on another host, port or scheme", () => {
    for (const other of ["https://evil.example.com", `${ORIGIN}:8443`, "http://plane.example.com"])
      expect(parseAttachmentLink(`${other}${PATH}`, ORIGIN, "http://localhost:8000")).toBeNull();
    expect(parseAttachmentLink(`${ORIGIN}@evil.example.com${PATH}`, ORIGIN)).toBeNull();
  });

  it("refuses other paths and broken URLs", () => {
    for (const href of [
      `/api/assets/v2/workspaces/w/projects/${PROJECT}/${ATTACHMENT}/`,
      `/x${PATH}`,
      `${PATH}more/`,
      PATH.replace(ATTACHMENT, "123"),
      "",
      "http://",
      "javascript:alert(1)",
    ])
      expect(parseAttachmentLink(href, ORIGIN)).toBeNull();
  });
});

describe("isPlainLeftClick", () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

  it("takes only the left button without a modifier key", () => {
    expect(isPlainLeftClick(plain)).toBe(true);
    for (const over of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }])
      expect(isPlainLeftClick({ ...plain, ...over })).toBe(false);
  });
});

describe("openLinkedAttachment", () => {
  const setup = (loaded: boolean, fetchAttachments: () => Promise<unknown>) => ({
    isLoaded: vi.fn(() => loaded),
    fetchAttachments: vi.fn(fetchAttachments),
    openPreview: vi.fn(),
    onDeleted: vi.fn(),
    onUnavailable: vi.fn(),
  });

  it("opens a loaded attachment at once, without a request", () => {
    const actions = setup(true, async () => []);
    void openLinkedAttachment(actions);
    expect(actions.openPreview).toHaveBeenCalledOnce();
    expect(actions.fetchAttachments).not.toHaveBeenCalled();
  });

  it("opens an attachment that the request brings", async () => {
    const actions = setup(false, async () => actions.isLoaded.mockReturnValue(true));
    await openLinkedAttachment(actions);
    expect(actions.openPreview).toHaveBeenCalledOnce();
    expect(actions.onDeleted).not.toHaveBeenCalled();
  });

  it("reports an attachment missing from the answer as deleted", async () => {
    const actions = setup(false, async () => []);
    await openLinkedAttachment(actions);
    expect(actions.onDeleted).toHaveBeenCalledOnce();
    expect(actions.openPreview).not.toHaveBeenCalled();
  });

  it("does not call a failed request a deletion", async () => {
    const actions = setup(false, () => Promise.reject(new Error("403")));
    await openLinkedAttachment(actions);
    expect(actions.onUnavailable).toHaveBeenCalledOnce();
    expect(actions.onDeleted).not.toHaveBeenCalled();
  });
});
