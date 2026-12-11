/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observable, runInAction } from "mobx";
// oxlint-disable-next-line import/no-unassigned-import -- stylesheet
import "./highlight.css";

export const HIGHLIGHT_MS = 1_500;

const highlighted = observable.set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const highlightIssue = (issueId: string) => {
  clearTimeout(timers.get(issueId));
  runInAction(() => highlighted.add(issueId));
  timers.set(
    issueId,
    setTimeout(() => {
      timers.delete(issueId);
      runInAction(() => highlighted.delete(issueId));
    }, HIGHLIGHT_MS)
  );
};

/** Class hook for the card components; call it from an `observer` render. */
export const getRemoteHighlightClass = (issueId: string) =>
  highlighted.has(issueId) ? "lantabura-remote-highlight" : undefined;
