/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Resolves to the user id, or null when not logged in. Rejects when Plane cannot be asked. */
export type Authenticate = (cookie: string | null, host: string | null) => Promise<string | null>;

type Options = {
  apiUrl: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  ttlMs?: number;
  clock?: () => number;
};

/** Asks Plane's API who owns the session cookie, cached briefly per cookie. */
export function createAuthenticator(options: Options): Authenticate {
  const request = options.fetch ?? fetch;
  const ttlMs = options.ttlMs ?? 60_000;
  const clock = options.clock ?? Date.now;
  const url = `${options.apiUrl.replace(/\/$/, "")}/api/users/me/`;
  const cache = new Map<string, { userId: string | null; at: number }>();

  return async (cookie, host) => {
    if (!cookie) return null;
    const hit = cache.get(cookie);
    if (hit && clock() - hit.at < ttlMs) return hit.userId;

    const headers: Record<string, string> = { cookie, accept: "application/json" };
    if (host) headers["x-forwarded-host"] = host;
    const response = await request(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });

    let userId: string | null = null;
    if (response.ok) {
      const body = (await response.json()) as { id?: unknown };
      userId = typeof body.id === "string" ? body.id : null;
    } else if (response.status !== 401 && response.status !== 403) {
      // An API that is restarting or overloaded says nothing about the session: do not cache it.
      throw new Error(`auth check answered ${response.status}`);
    }

    if (cache.size >= 5000) cache.clear();
    cache.set(cookie, { userId, at: clock() });
    return userId;
  };
}
