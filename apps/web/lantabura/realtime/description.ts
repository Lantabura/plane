/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Mounted description editors and the "someone else changed it" notices of those that must not be touched.
import { observable, runInAction } from "mobx";
import type { IIssueStore } from "@/store/issue/issue.store";
import type { TActorId } from "./contract";

export type TDescriptionEditor = {
  isBusy: () => boolean;
  getHtml: () => string | undefined;
  replace: (html: string) => void;
};

export type TPendingDescription = { html: string; actorId: TActorId };

const editors = new Map<string, Set<TDescriptionEditor>>();

export const pendingDescriptions = observable.map<string, TPendingDescription>([], { deep: false });

export const setPendingDescription = (issueId: string, pending: TPendingDescription | undefined) =>
  runInAction(() => {
    if (pending) pendingDescriptions.set(issueId, pending);
    else pendingDescriptions.delete(issueId);
  });

export const registerDescriptionEditor = (issueId: string, editor: TDescriptionEditor) => {
  const set = editors.get(issueId) ?? new Set<TDescriptionEditor>();
  editors.set(issueId, set.add(editor));
  return () => {
    set.delete(editor);
    if (set.size > 0) return;
    editors.delete(issueId);
    setPendingDescription(issueId, undefined);
  };
};

export const getDescriptionEditorState = (issueId: string) => {
  const mounted = Array.from(editors.get(issueId) ?? []);
  return { isBusy: mounted.some((editor) => editor.isBusy()), html: mounted[0]?.getHtml() };
};

/** Show the server description in the editors and the store. */
export const applyDescription = (
  issues: Pick<IIssueStore, "issuesMap" | "addIssue">,
  issueId: string,
  html: string
) => {
  setPendingDescription(issueId, undefined);
  for (const editor of editors.get(issueId) ?? []) editor.replace(html || "<p></p>");
  const issue = issues.issuesMap[issueId];
  if (issue) issues.addIssue([{ ...issue, description_html: html }]);
};
