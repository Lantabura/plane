/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Event contract v1 of apps/realtime (lantabura/SPEC.md, section 2.4). Events carry IDs only.

export const REALTIME_VERSION = 1;

export const ISSUE_TOPICS = [
  "props",
  "description",
  "comments",
  "reactions",
  "links",
  "attachments",
  "relations",
  "sub_issues",
  "activity",
] as const;

export type TIssueTopic = (typeof ISSUE_TOPICS)[number];

/** `null` stands for a system change. */
export type TActorId = string | null;

export type THelloEvent = { v: 1; me: string; server_time: string };

export type TIssueEventItem = { i: string; a: TActorId[]; t: TIssueTopic[] };

export type TIssueEvent = { v: 1; w: string; p: string; items: TIssueEventItem[] };

export type TNotificationEvent = { v: 1; w: string };

export type TEntityEvent = { v: 1; w: string; p: string | null; e: string; ids: string[]; a: TActorId[] };

export type TResyncEvent = { v: 1; reason: string };

type TPayload = Record<string, unknown>;

const isObject = (value: unknown): value is TPayload => typeof value === "object" && value !== null;

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const toActors = (value: unknown): TActorId[] =>
  Array.isArray(value) ? value.filter((actor): actor is TActorId => actor === null || isId(actor)) : [];

const isTopic = (value: unknown): value is TIssueTopic => (ISSUE_TOPICS as readonly unknown[]).includes(value);

const parsePayload = (data: unknown): TPayload | undefined => {
  if (typeof data !== "string") return undefined;
  try {
    const payload: unknown = JSON.parse(data);
    return isObject(payload) && payload.v === REALTIME_VERSION ? payload : undefined;
  } catch {
    return undefined;
  }
};

export const parseHelloEvent = (data: unknown): THelloEvent | undefined => {
  const payload = parsePayload(data);
  if (!payload || !isId(payload.me)) return undefined;
  return { v: 1, me: payload.me, server_time: String(payload.server_time ?? "") };
};

export const parseIssueEvent = (data: unknown): TIssueEvent | undefined => {
  const payload = parsePayload(data);
  if (!payload || !isId(payload.w) || !isId(payload.p) || !Array.isArray(payload.items)) return undefined;

  const items: TIssueEventItem[] = [];
  for (const item of payload.items) {
    if (!isObject(item) || !isId(item.i)) continue;
    const topics = Array.isArray(item.t) ? item.t.filter(isTopic) : [];
    // a newer server may know topics this client does not: refresh the common parts
    items.push({ i: item.i, a: toActors(item.a), t: topics.length > 0 ? topics : ["props", "activity"] });
  }

  return items.length > 0 ? { v: 1, w: payload.w, p: payload.p, items } : undefined;
};

export const parseNotificationEvent = (data: unknown): TNotificationEvent | undefined => {
  const payload = parsePayload(data);
  return payload && isId(payload.w) ? { v: 1, w: payload.w } : undefined;
};

export const parseEntityEvent = (data: unknown): TEntityEvent | undefined => {
  const payload = parsePayload(data);
  if (!payload || !isId(payload.w) || !isId(payload.e)) return undefined;
  return {
    v: 1,
    w: payload.w,
    p: isId(payload.p) ? payload.p : null,
    e: payload.e,
    ids: Array.isArray(payload.ids) ? payload.ids.filter(isId) : [],
    a: toActors(payload.a),
  };
};

export const parseResyncEvent = (data: unknown): TResyncEvent | undefined => {
  const payload = parsePayload(data);
  return payload ? { v: 1, reason: String(payload.reason ?? "") } : undefined;
};
