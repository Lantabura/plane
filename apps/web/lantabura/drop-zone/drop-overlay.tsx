/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@plane/utils";

export type TDropOverlayTone = "idle" | "hover" | "warning";

const TONE_CLASSES: Record<TDropOverlayTone, string> = {
  idle: "border-strong bg-surface-1/85 text-tertiary",
  hover: "border-accent-strong bg-accent-subtle text-accent-primary",
  warning: "border-warning-strong bg-warning-subtle text-warning-primary",
};

type Props = {
  /** Which target this is; the acceptance script finds the overlays by it. */
  target: "description" | "attachments" | "comment";
  tone: TDropOverlayTone;
  /** Bold first line, shown while the pointer is over the target. */
  title?: string;
  /** What the target accepts. */
  caption: string;
};

/**
 * Dashed outline and caption laid over a drop target while a file is dragged. It never takes the pointer, so
 * the drag events keep reaching the editor or the attachments underneath.
 */
export function DropOverlay(props: Props) {
  const { target, tone, title, caption } = props;
  return (
    <div
      aria-hidden
      data-lantabura-drop-target={target}
      data-lantabura-drop-overlay={tone}
      className={cn(
        "pointer-events-none absolute inset-0 z-30 flex items-start justify-center rounded-md border-2 border-dashed px-3 py-3 text-center transition-colors",
        TONE_CLASSES[tone]
      )}
    >
      <div className="flex max-w-full flex-col items-center gap-0.5">
        {title && <span className="text-body-xs-semibold">{title}</span>}
        <span className="text-body-xs-regular">{caption}</span>
      </div>
    </div>
  );
}
