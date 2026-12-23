/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** What the URL of a work item attachment names (`asset_url` of `FileAsset`, apps/api/plane/db/models/asset.py). */
export type TAttachmentLink = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  attachmentId: string;
};

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const ATTACHMENT_PATH = new RegExp(
  `^/api/assets/v2/workspaces/([\\w-]+)/projects/(${UUID})/issues/(${UUID})/attachments/(${UUID})/?$`,
  "i"
);

/**
 * The attachment a link points at, or null. Only links to this app (`origin`) or to its API (`apiBaseUrl`, empty
 * when the API is on the same origin) count: another host may have the same path.
 */
export function parseAttachmentLink(href: string, origin: string, apiBaseUrl = ""): TAttachmentLink | null {
  let url: URL;
  let api: URL;
  try {
    url = new URL(href, origin);
    api = new URL(apiBaseUrl || origin, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin && url.origin !== api.origin) return null;
  let path = url.pathname;
  // the API base URL may have a path of its own
  const basePath = api.pathname.replace(/\/+$/, "");
  if (url.origin === api.origin && basePath && path.startsWith(`${basePath}/`)) path = path.slice(basePath.length);

  const match = ATTACHMENT_PATH.exec(path);
  if (!match) return null;
  return {
    workspaceSlug: match[1],
    projectId: match[2].toLowerCase(),
    issueId: match[3].toLowerCase(),
    attachmentId: match[4].toLowerCase(),
  };
}

type TMouse = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export const isPlainLeftClick = (event: TMouse): boolean =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

type TOpenActions = {
  isLoaded: () => boolean;
  fetchAttachments: () => Promise<unknown>;
  openPreview: () => void;
  onDeleted: () => void;
  /** The attachments could not be read (no access, network). */
  onUnavailable: () => void;
};

/** Opens a linked attachment, reading the work item's attachments first when the store does not have it. */
export async function openLinkedAttachment(actions: TOpenActions): Promise<void> {
  if (!actions.isLoaded()) {
    try {
      await actions.fetchAttachments();
    } catch {
      actions.onUnavailable();
      return;
    }
  }
  if (actions.isLoaded()) actions.openPreview();
  else actions.onDeleted();
}
