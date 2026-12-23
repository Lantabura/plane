/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The fork is an internal tool: Plane's own commercial and promotional interface stays hidden for everybody
// (lantabura/ui-ux/FEEDBACK-3.md). Each upstream caller imports its component from here instead of from upstream, so
// its JSX does not change. lantabura/checks/branding.ts guards that they stay hidden.

function Hidden() {
  return null;
}

export {
  /** "Star us on GitHub" in the top bar. */
  Hidden as StarUsOnGitHubLink,
  /** "Community" at the bottom of the sidebar, with the modal of paid plans behind it. */
  Hidden as WorkspaceEditionBadge,
  /** "Join 10,000+ teams" and the company logos on the sign-in pages. */
  Hidden as AuthFooter,
};

/** Plane's own terms and privacy policy on the sign-in pages. They do not apply to an internal tool. */
export function TermsAndConditions(_props: { authType?: unknown }) {
  return null;
}
