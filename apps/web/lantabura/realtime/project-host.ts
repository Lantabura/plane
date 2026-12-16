/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// What the project sync needs from React: the translator and the router only exist inside components.
// use-project-host.ts fills this in; the sync reads it when it has something to say.

export type TProjectHost = {
  t: (key: string, params?: Record<string, unknown>) => string;
  navigate: (path: string) => void;
};

let host: TProjectHost | undefined;

export const setProjectHost = (next: TProjectHost | undefined) => {
  host = next;
};

export const getProjectHost = () => host;
