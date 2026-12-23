/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import { flushSync } from "react-dom";
import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { Accordion, AccordionHeader, AccordionItem, AccordionPanel } from "@makeplane/propel/components/accordion";
import { Button } from "@makeplane/propel/components/button";
import { AccordionTrigger } from "@makeplane/propel/elements/accordion";
import { ChevronDownOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { RELEASE_NOTES } from "./notes";
import type { ReleaseNote } from "./notes";
import { nextCount } from "./paging";
import { formatDate, newestNote } from "./release-notes";

const GROUPS = ["added", "improved", "fixed"] as const;

/** The points of one release. The accordion mounts them when the release is opened. */
function ReleasePoints({ note }: { note: ReleaseNote }) {
  const { t } = useTranslation();
  return (
    <div data-lantabura-release-points={note.version} className="space-y-3">
      {GROUPS.map((group) => {
        const points = note[group];
        if (!points?.length) return null;
        return (
          <div key={group} className="space-y-1">
            <h4 className="text-body-xs-semibold text-secondary">{t(`lantabura.release_notes.${group}`)}</h4>
            <ul lang="id" className="list-disc space-y-1 ps-5 text-body-sm-regular text-primary">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** One release. The notes are Indonesian in every interface language, hence `lang`. */
function Release({ note }: { note: ReleaseNote }) {
  const { t } = useTranslation();
  const id = `lantabura-release-${note.number}`;
  return (
    <AccordionItem value={note.version} data-lantabura-release-note={note.version}>
      <AccordionHeader>
        {/* propel's own trigger takes only a one-line label; the summary tells what is inside a closed release */}
        <BaseAccordion.Trigger
          render={<AccordionTrigger />}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-summary`}
          className="group/release"
        >
          <span className="min-w-0 flex-1 space-y-0.5 text-start whitespace-normal">
            <span id={`${id}-title`} className="block text-body-md-semibold text-primary">
              {t("lantabura.release_notes.release", { number: note.number })}
              <span className="text-body-sm-regular text-tertiary">
                {" · "}
                <time dateTime={note.date} lang="id">
                  {formatDate(note.date)}
                </time>
              </span>
            </span>
            <span id={`${id}-summary`} lang="id" className="block text-body-sm-regular text-secondary">
              {note.summary}
            </span>
          </span>
          <ChevronDownOutline
            aria-hidden="true"
            className="size-4 shrink-0 text-icon-secondary transition-transform duration-200 group-data-panel-open/release:rotate-180 motion-reduce:transition-none"
          />
        </BaseAccordion.Trigger>
      </AccordionHeader>
      <AccordionPanel>
        <ReleasePoints note={note} />
      </AccordionPanel>
    </AccordionItem>
  );
}

export type ReleaseListHandle = { showMore: () => void };

/** The releases, newest first and open. Older ones come in steps: on scroll (the window calls `showMore`) or by button. */
export function ReleaseList({ ref }: { ref?: Ref<ReleaseListHandle> }) {
  const { t } = useTranslation();
  const [count, setCount] = useState(() => nextCount(0, RELEASE_NOTES.length));
  const listRef = useRef<HTMLDivElement>(null);
  const newest = newestNote();

  const showMore = () => setCount((current) => nextCount(current, RELEASE_NOTES.length));
  useImperativeHandle(ref, () => ({ showMore }), []);

  /** The button moves down or goes away, so the focus goes to the first release it added. */
  const showMoreByButton = () => {
    flushSync(showMore);
    listRef.current?.querySelectorAll<HTMLElement>("[data-lantabura-release-note] h3 button")[count]?.focus();
  };

  return (
    <div ref={listRef}>
      <Accordion multiple defaultValue={newest ? [newest.version] : []}>
        {RELEASE_NOTES.slice(0, count).map((note) => (
          <Release key={note.version} note={note} />
        ))}
      </Accordion>
      {count < RELEASE_NOTES.length && (
        <div className="flex justify-center py-3">
          <Button
            variant="ghost"
            size="sm"
            stretch="auto"
            label={t("load_more")}
            onClick={showMoreByButton}
            data-lantabura-release-notes-more
          />
        </div>
      )}
    </div>
  );
}
