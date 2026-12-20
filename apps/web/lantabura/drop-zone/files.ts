/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Pure rules of the work item drop zones (no DOM, no React): what a dragged file is, which files a drop may upload.

/** Files taken from one drop onto the attachments. */
export const MAX_FILES_PER_DROP = 10;

/**
 * Mirror of `ACCEPTED_IMAGE_MIME_TYPES` in packages/editor/src/constants/config.ts: the only files the description
 * editor inserts (see `dependencies` in lantabura/upstream-touchpoints.yml).
 */
export const DESCRIPTION_IMAGE_MIME_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];

export const isDescriptionImage = (mimeType: string): boolean =>
  DESCRIPTION_IMAGE_MIME_TYPES.includes(mimeType.toLowerCase());

/** A drag carries files when its `types` list `Files` (text and link drags do not). */
export const hasFiles = (types: ArrayLike<string> | null | undefined): boolean =>
  types != null && Array.from(types).includes("Files");

type TDragItem = { kind: string; type: string };

/**
 * What the dragged files are, for the description: only the MIME types are readable while dragging.
 * `unknown` covers files without a type (the browser does not know the extension) and drags without items.
 */
export type TDragKind = "images" | "other" | "mixed" | "unknown";

export function classifyDragItems(items: ArrayLike<TDragItem> | null | undefined): TDragKind {
  let images = 0;
  let others = 0;
  let unknown = 0;
  for (const item of Array.from(items ?? [])) {
    if (item.kind !== "file") continue;
    if (!item.type) unknown += 1;
    else if (isDescriptionImage(item.type)) images += 1;
    else others += 1;
  }
  if (others > 0) return images > 0 || unknown > 0 ? "mixed" : "other";
  if (images > 0) return "images";
  return "unknown";
}

/** Dropped files, split into what the description editor inserts and what it ignores. */
export function splitByDescriptionType<T extends { type: string }>(files: T[]): { images: T[]; others: T[] } {
  const images: T[] = [];
  const others: T[] = [];
  for (const file of files) (isDescriptionImage(file.type) ? images : others).push(file);
  return { images, others };
}

export type TBatchPlan<T> = {
  /** In drop order, at most `maxFiles`. */
  upload: T[];
  tooLarge: T[];
  /** Valid files beyond `maxFiles`. */
  overflow: T[];
};

/**
 * Which files of one drop upload. Files over `maxSize` are skipped and do not use a slot; of the others the
 * first `maxFiles` upload and the rest overflow.
 */
export function planBatch<T extends { size: number }>(
  files: T[],
  maxSize: number,
  maxFiles: number = MAX_FILES_PER_DROP
): TBatchPlan<T> {
  const plan: TBatchPlan<T> = { upload: [], tooLarge: [], overflow: [] };
  const limited = Number.isFinite(maxSize) && maxSize > 0;
  for (const file of files) {
    if (limited && file.size > maxSize) plan.tooLarge.push(file);
    else if (plan.upload.length < maxFiles) plan.upload.push(file);
    else plan.overflow.push(file);
  }
  return plan;
}

export type TSkipNotice =
  | { key: "skipped_too_large"; values: { count: number; size: number } }
  | { key: "skipped_over_limit"; values: { count: number; max: number } };

/** `10485760` -> `10`, `1572864` -> `1.5`. */
export const formatMegabytes = (bytes: number): number => Number((bytes / 1024 / 1024).toFixed(1));

/** One notice per reason the drop skipped files; empty when nothing was skipped. */
export function skipNotices(
  plan: Pick<TBatchPlan<unknown>, "tooLarge" | "overflow">,
  maxSize: number,
  maxFiles: number = MAX_FILES_PER_DROP
): TSkipNotice[] {
  const notices: TSkipNotice[] = [];
  if (plan.tooLarge.length > 0) {
    notices.push({
      key: "skipped_too_large",
      values: { count: plan.tooLarge.length, size: formatMegabytes(maxSize) },
    });
  }
  if (plan.overflow.length > 0) {
    notices.push({ key: "skipped_over_limit", values: { count: plan.overflow.length, max: maxFiles } });
  }
  return notices;
}
