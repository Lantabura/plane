/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure decisions of the Pages sync, free of store and DOM access.
import { isEqual, sortBy } from "lodash-es";
import type { TPage } from "@plane/types";

/** What a list row and the open page's chrome show, and what decides whether this user may edit or read. */
export type TPageFields = Pick<
  TPage,
  "name" | "access" | "is_locked" | "archived_at" | "owned_by" | "project_ids" | "logo_props" | "color"
>;

/** A page as the server sends it. */
export type TPageData = Partial<TPage> & { id: string };

/** Fields taken from the server's page. Never the description (the editor is collaborative) or `is_favorite`. */
export const APPLIED_FIELDS = [
  "access",
  "is_locked",
  "archived_at",
  "owned_by",
  "project_ids",
  "logo_props",
  "color",
  "label_ids",
  "updated_at",
  "updated_by",
  "deleted_at",
] as const satisfies readonly (keyof TPage)[];

export const pickAppliedFields = (page: TPageData): Partial<TPage> => {
  const picked: Partial<TPage> = {};
  for (const field of APPLIED_FIELDS) if (field in page) (picked as Record<string, unknown>)[field] = page[field];
  return picked;
};

type TChangedField = keyof TPageFields;

const normalize = (fields: Partial<TPageFields>) => ({
  ...fields,
  // the store holds `undefined` where the server sends `null`
  archived_at: fields.archived_at ?? null,
  color: fields.color ?? null,
  name: fields.name ?? "",
  project_ids: sortBy(fields.project_ids ?? []),
});

/** The fields that differ; a field the server left out is not compared. */
export const diffPage = (before: Partial<TPageFields>, server: Partial<TPageFields>): TChangedField[] => {
  const a = normalize(before);
  const b = normalize(server);
  const fields: TChangedField[] = [
    "name",
    "access",
    "is_locked",
    "archived_at",
    "owned_by",
    "project_ids",
    "logo_props",
    "color",
  ];
  return fields.filter((field) => field in server && !isEqual(a[field], b[field]));
};

export type TPageNotice = "locked" | "unlocked" | "archived" | "restored";

/** What the open page's reader should be told: the editor turns read-only or editable. */
export const pageNotices = (before: Partial<TPageFields>, server: Partial<TPageFields>): TPageNotice[] => {
  const notices: TPageNotice[] = [];
  const changed = diffPage(before, server);
  if (changed.includes("is_locked")) notices.push(server.is_locked ? "locked" : "unlocked");
  if (changed.includes("archived_at")) notices.push(server.archived_at ? "archived" : "restored");
  return notices;
};

/** The server answers 404 for a page that is deleted or private to someone else, 403 where the role does not allow it. */
export const isPageGone = (status: number | undefined) => status === 403 || status === 404;

export const pagesListPath = (workspaceSlug: string, projectId: string) =>
  `/${workspaceSlug}/projects/${projectId}/pages`;

type TNameService = { update: (payload: Partial<TPage>) => Promise<Partial<TPage>> };

/**
 * A page saves its name to the server 2 s after `name` changes, whoever changed it. A name taken from the server
 * must not be saved again: it would write the viewer's copy over a newer name of the author. `expect` wraps the
 * page's `services.update` (once) so that the one save that follows is dropped. Any other save goes through,
 * and so does a save of a different name.
 */
export const createNameEchoGuard = () => {
  const expected = new WeakMap<object, string>();
  const wrapped = new WeakSet<object>();

  return {
    expect: (page: object, services: TNameService, name: string) => {
      expected.set(page, name);
      if (wrapped.has(page)) return;
      wrapped.add(page);
      const save = services.update;
      services.update = (payload) => {
        const keys = Object.keys(payload);
        if (keys.length === 1 && keys[0] === "name") {
          const isEcho = expected.get(page) === payload.name;
          expected.delete(page);
          if (isEcho) return Promise.resolve({});
        }
        return save(payload);
      };
    },
  };
};
