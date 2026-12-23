# Acceptance criteria

What a new version of the fork must still do. The text of R1 is section 5 of
[`lantabura/SPEC.md`](../SPEC.md), R-ID is section 6, R2 core is `v1.5.1-lb.3`. Each criterion is
mapped to what covers it:

- **script**: a Playwright script in this folder, run against the local stack (see `README.md`);
- **unit**: a test that runs without a browser (`bun test` in `apps/realtime`, `pnpm --filter=web test`);
- **check**: a script in `lantabura/checks`;
- **manual**: no automation; the procedure is in the last column or in `README.md`. A manual criterion
  needs a human (or an agent with a browser) in the upgrade run, and the report says which was done.

"≤ 3 s" means: the change shows up in the other open tab within 3 s, without a reload (the scripts allow
3.5 s to leave room for the poll interval of 1.5 s).

## R1: realtime boards, peek and detail views (SPEC section 5)

| #   | Criterion                                                                                                         | Covered by                                                                                                                                                 | How / what is left                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A drags a card to another column: it moves in B, with a short highlight.                                          | script `smoke.mjs` `swimlane`, `filters`, `views`, `counts-move`, `gantt-highlight`; unit `board-sync.test.ts`, `manual-drag.test.ts`, `decisions.test.ts` | The scripts change the work item through the API (same events as a drag). The mouse drag itself and the highlight on kanban/list/spreadsheet/calendar are **manual**: drag in A, watch B.   |
| 2   | A sets the assignee to B: B's badge/inbox update; C with the peek open sees the new assignee and the activity.    | script `r2.mjs` `5` (assignee avatar on the card); unit `apps/realtime/tests/grouping.test.ts`, `recipients.test.ts`                                       | Peek of C and B's inbox are **manual**.                                                                                                                                                     |
| 3   | A creates/edits/deletes a comment: B's open peek follows; B's in-progress comment/description text is never lost. | unit `description.test.ts`, `decisions.test.ts`                                                                                                            | The editor behaviour (typing in B while A saves) is **manual**: type in B's description, save in A, B keeps the text and shows the "Load latest" notice.                                    |
| 4   | A creates/deletes/archives a work item: it appears/disappears in B.                                               | script `smoke.mjs` `counts-delete`, `counts-move`; unit `counts-sync.test.ts`, `change-source.test.ts`                                                     | Create and archive are **manual**.                                                                                                                                                          |
| 5   | Label, priority, dates, cycle, module changes: card and peek in B follow; cycle/module pages add/remove the card. | script `smoke.mjs` `filters`, `views`, `calendar`, `gantt-update`; `r2.mjs` `3a`, `4a`                                                                     | Peek and the cycle/module pages are **manual**.                                                                                                                                             |
| 6   | Links, attachments, reactions, relations, sub-work items update in B's peek.                                      | unit `apps/realtime/tests/topics.test.ts`; check `topics.ts` (every activity field is mapped to a topic)                                                   | Peek refresh is **manual**: add a link/attachment/reaction/relation in A.                                                                                                                   |
| 7   | A reads a notification on device 1: the badge on A's device 2 decreases.                                          | unit `apps/realtime/tests/recipients.test.ts`, `apps/web/lantabura/realtime/decisions.test.ts` (`staleNotificationIds`)                                    | **Manual**: two sessions of A.                                                                                                                                                              |
| 8   | `realtime` stopped: Plane works normally; started again: B catches up without reload.                             | none                                                                                                                                                       | **Manual**: `dc stop realtime`, change something in A, reload B (it shows the change), `dc start realtime`, change again, B follows without reload. `dc` as in `lantabura/local/README.md`. |
| 9   | Own changes never make a card jump back or flicker.                                                               | unit `local-writes.test.ts`, `decisions.test.ts`                                                                                                           | Drag a card in A repeatedly: it must not bounce. **Manual**.                                                                                                                                |

Other R1 behaviour the scripts cover (not numbered in the SPEC): active filters and saved views follow
changes (`filters`, `views`), sub-grouped boards (`swimlane`), the Gantt layout incl. holding remote changes
while a bar is dragged (`gantt-*`), a guest sees the board and follows changes (`guest`), column counts of
pages that are not loaded (`counts-*`), and no console errors in B (`smoke-console`).

## R-ID: Indonesian (SPEC section 6)

| Criterion                                                                                                              | Covered by                                                 | How / what is left                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id/*.json` has exactly the keys of `en` (values only were changed).                                                   | check `locales.ts`; `pnpm --filter=@plane/i18n sync:check` | Run both after every merge.                                                                                                                  |
| Placeholders, ICU plurals and tags intact.                                                                             | check `locales.ts` (placeholder warnings); `sync:check`    | Read each warning.                                                                                                                           |
| Glossary and register ("kamu"; Work item, Cycle, Module, ... kept in English; Penanggung jawab, Tenggat, Status, ...). | script `rid.mjs` (spot check of the UI)                    | New upstream keys are translated with `.claude/skills/translate/SKILL.md` and `lantabura/R-ID.md`; read the new strings. **Manual** review.  |
| A profile with language `en` is shown in Indonesian; the language dropdown reads Indonesian.                           | script `rid.mjs`                                           |                                                                                                                                              |
| Signed-out pages (no stored language) start in Indonesian.                                                             | script `rid.mjs`                                           |                                                                                                                                              |
| `lantabura/sql/set-language-id.sql` still matches `profiles.language`.                                                 | check `grants.ts` does not cover it                        | **Manual** on a restored dump: the table `profiles` and the column `language` exist (`grep -n "language" apps/api/plane/db/models/user.py`). |

## R2 core: project entities (`v1.5.1-lb.3`)

| #   | Criterion                                                                                                                               | Covered by                                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | New state, with a card moved into it: the column and the card appear in B.                                                              | script `r2.mjs` `1`; unit `r2-scenario.test.ts`                                                              |
| 2   | State rename, color, order, delete of an empty state follow in B.                                                                       | script `r2.mjs` `2`; unit `entity-sync.test.ts`, `entity-stores.test.ts`                                     |
| 3   | New label on a card shows its chip; on a board grouped by label the new column and the card appear.                                     | script `r2.mjs` `3a`, `3b`                                                                                   |
| 4   | New cycle and module appear on the card and in B's dropdowns.                                                                           | script `r2.mjs` `4a`, `4b`                                                                                   |
| 5   | A new project member, assigned to a work item, shows on B's card.                                                                       | script `r2.mjs` `5`                                                                                          |
| 6   | Safety net: a work item that names an id the store does not know makes the tab refetch that list (also when the entity event was lost). | unit `entity-sync.test.ts` ("safety net"), `r2-scenario.test.ts`                                             |
| 7   | Settings > States and Labels follow create / rename / delete.                                                                           | script `r2.mjs` `7a`, `7b`                                                                                   |
| 8   | Ten rapid changes of one kind cost at most 1-2 GET requests in B.                                                                       | script `r2.mjs` `8-state`, `8-label`, `8-cycle`, `8-module`; unit `entity-sync.test.ts` ("ten rapid events") |
| -   | No console errors in B during all of it.                                                                                                | script `r2.mjs` `8-console`                                                                                  |

## R3 part 1: outside the project board (`v1.5.1-lb.4`)

| #   | Criterion                                                                                                 | Covered by                                                             |
| --- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | B added to a project: it shows in B's sidebar; a renamed project follows.                                 | script `r3.mjs` `1a`, `1b`; unit `project-sync.test.ts`                |
| 2   | B removed from a project while inside it: a toast (`id`: "Kamu dikeluarkan ...") and B lands on Projects. | script `r3.mjs` `2`; unit `project-sync.test.ts`                       |
| 3   | Your Work (assigned): a new assignment appears, a rename follows with the highlight, an unassign leaves.  | script `r3.mjs` `3a`-`3c`; unit `page-sync.test.ts`                    |
| 4   | All work items (workspace view): a new work item appears; a rename follows with the highlight.            | script `r3.mjs` `4a`, `4b`; unit `page-sync.test.ts`                   |
| 5   | A new workspace view shows in B's view list.                                                              | script `r3.mjs` `5`                                                    |
| 6   | An estimate point edited (`bulk_update`, no `updated_at`) makes B refetch the estimates.                  | script `r3.mjs` `6`; unit `apps/realtime/tests/checksum-watch.test.ts` |
| 7   | A new default state (`QuerySet.update`) makes B refetch the states.                                       | script `r3.mjs` `7`; unit `apps/realtime/tests/checksum-watch.test.ts` |
| 8   | List layout: a remote change highlights the row.                                                          | script `r3.mjs` `8`                                                    |
| -   | No console errors in B.                                                                                   | script `r3.mjs` `9-console`                                            |

Manual: created/subscribed tabs, project view list, a remote filter change of the open workspace view,
the toast for a project deleted by someone else ("Kamu tidak lagi punya akses ..."), and Firefox no longer
logging "connection interrupted" when the page is left (the stream closes on `pagehide`).

## R3 part 2 (`v1.5.1-lb.5`)

Every change reaches B within 3 s, without a reload, a loader or a flicker; at most 1–2 requests per kind
for a burst.

| #   | Criterion                                                                                                | Covered by                                                               |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | Open workspace view (spreadsheet only in v1.5.1): a remote change of its order or properties is applied. | script `r5.mjs` `1`; unit `page-sync.test.ts`                            |
| 2   | Open project view: a saved remote change of its filters is applied; unsaved local layout survives focus. | script `r5.mjs` `2`, `2b`; unit `page-sync.test.ts`                      |
| 3   | B has unsaved filter changes in the open view: they stay, and a toast names who changed the view.        | manual; unit `page-sync.test.ts` (`decideViewFilters`)                   |
| 4   | Your Work and workspace views: a work item with an unknown state or label makes B refetch that list.     | unit `page-sync.test.ts` ("safety net")                                  |
| 5   | Intake: a new, renamed or deleted intake work item follows in B's list; accept/decline/snooze follow.    | script `r5.mjs` `3a`–`3c`; unit `intake-sync.test.ts`; manual            |
| 6   | Project detail: a remote change of the open project (features, name) is fetched.                         | script `r5.mjs` `4`; unit `project-sync.test.ts`                         |
| 7   | Pages list: a new or renamed public page follows; a private page of A never shows in B.                  | script `r5.mjs` `5a`–`5c`; unit `apps/realtime/tests/page-watch.test.ts` |
| 8   | Open page: locked by A, B's editor turns read-only; deleted by A, B gets a toast and lands on Pages.     | script `r5.mjs` `6a`, `6b`; unit `pages-sync.test.ts`                    |
| 9   | Home: a renamed recent work item follows; stickies and quick links are not synced.                       | script `r5.mjs` `7`; unit `home-core.test.ts`                            |
| 10  | Home: the work item opened last is first in Recents, at once; a work item B creates shows there.         | script `r5.mjs` `7b`, `7d`, `7e`; unit `home-recents.test.ts`            |
| 11  | A peek outside its project (Home) shows label names, cycle and module: the project's lists are loaded.   | script `r5.mjs` `7c`; unit `entity-sync.test.ts` ("ensureLoaded")        |
| -   | No console errors in B.                                                                                  | script `r5.mjs` `9-console`                                              |

Manual: archive and unarchive in the Pages list, a page turned private (it leaves B's list), accept, decline
and snooze in Intake, layout change of a project view, criterion 3 in both views.

## UI/UX feedback round 1 (`v1.5.1-lb.6`)

Scope: [`lantabura/ui-ux/FEEDBACK-1.md`](../ui-ux/FEEDBACK-1.md). Work item peek and full page.

| #   | Criterion                                                                                                                   | Covered by                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | A file dragged in shows both drop targets with what they accept; the one under the pointer says "Drop here".                | script `r6-drop.mjs` `A1`–`A6` (page and peek)                                              |
| 1b  | A real drop lands: images go on their own line under the pointer's line (or at the end), files upload, no upload row stays. | script `r6-drop.mjs` `R1`–`R3` (page and peek, Chromium), `B1c`; unit `editor-drop.test.ts` |
| 2   | A non-image over the description warns; dropped anyway, a toast points to Attachments.                                      | script `r6-drop.mjs` `A7`, `A8`                                                             |
| 3   | Up to 10 files per drop upload one after another; too large or beyond 10 are skipped with one toast.                        | script `r6-drop.mjs` `B1`–`B3b`; unit `files.test.ts`                                       |
| 4   | Text files (TXT, CSV, MD, JSON, SQL) can be attached; every file picker of the work item takes several files.               | script `r6-drop.mjs` `B4`, `B5`; unit `text-type.test.ts`                                   |
| 5   | A click on an attachment opens the lightbox (image, PDF, text, "not available"); no download starts.                        | script `r6-preview.mjs` `p1`–`p5`, `d1`–`d5`                                                |
| 6   | Esc closes only the lightbox; ‹ › and the arrow keys walk all attachments; Download and new tab work.                       | script `r6-preview.mjs` `p6`–`p9`                                                           |
| -   | No console errors.                                                                                                          | scripts `r6-drop.mjs` `9-console`, `r6-preview.mjs` `c1`                                    |

Manual: a real drag from the file manager (the scripts use synthetic and CDP drags, not an OS drag) of images, a PDF and a folder of
mixed files onto both targets; a video and an audio file in the lightbox; dark and light theme; Indonesian and
English.

## UI/UX feedback round 2 (`v1.5.1-lb.7`)

Scope: [`lantabura/ui-ux/FEEDBACK-2.md`](../ui-ux/FEEDBACK-2.md). The comment box (new and edit) on the full page, in the
peek and in Intake; the description and attachments of Intake. Unit tests in `apps/web/lantabura/comment-drop/`.

| #   | Criterion                                                                                                            | Covered by                                             |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1   | A file dragged in shows the overlays of description, attachments and comment together; the box keeps its height.     | script `r7-comment.mjs` `O1`–`O5` (page, peek, Intake) |
| 2   | Images go into the comment on their own line, other files to Attachments with a link; images are not in Attachments. | `C1`–`C3`, `V1`, `page-R1`, `page-R2`, `peek-R1`; unit |
| 3   | Up to 10 files per drop of all types; too large or beyond 10 are skipped with a toast, never an alert.               | `M1`–`M4`, `D1`, `8-alert`                             |
| 4   | Nothing can be sent while a file uploads; afterwards the button works without typing.                                | `G1`–`G2c`; unit                                       |
| 5   | A failed file is taken out with one toast; the rest can be sent.                                                     | `F1`, `F2`; unit                                       |
| 6   | The link opens the lightbox; a deleted attachment gives a toast; removing the link keeps the attachment.             | `L1`, `L2`, `X1`, `E3`, `peek-L1`, `peek-L2`           |
| 7   | The edit form works the same, and what was sent shows after a reload.                                                | `E1`, `E2`, `P1`, `P2`                                 |
| 8   | Intake: the attachments take several files, dropped or picked.                                                       | `intake-A1`, `intake-A2`, `intake-C1`                  |
| -   | No console errors.                                                                                                   | `9-console`                                            |

Manual: a real drag from the file manager onto the comment, a file copied in the file manager and pasted (Firefox
too, its synthetic paste carries no files), images from the toolbar button, a phone-sized window, a guest.

## The work item menu (`v1.5.1-lb.7.1`)

An upstream bug: from the "..." menu of a card on the board, in the list and in the calendar, Edit and Make a copy
did not save. The owner also asked for copies to be on top whatever the sorting (`apps/web/lantabura/copy-on-top/`):
in the manual order that place is saved for everybody; in the other sortings it lasts in this tab until the page is
reloaded.

| #   | Criterion                                                                                                                                 | Covered by                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | Edit saves the new name, keeps the description and closes the modal, in board, list, calendar, spreadsheet.                               | script `r8-quick-actions.mjs` `kanban-edit`, `list-edit`, `calendar-edit`, `spreadsheet-edit` |
| 2   | Make a copy creates a second work item with the same priority and description; the first one is unchanged.                                | `kanban-copy`, `list-copy`, `calendar-copy`, `spreadsheet-copy`                               |
| 3   | A copy is the first of its list or column in every sorting, at once and when the board is loaded again; sorted by hand it is saved there. | `top-list-*`, `top-kanban-*`, `top-later-page`; unit                                          |
| 4   | Delete deletes the work item.                                                                                                             | `delete`                                                                                      |

## Branding and release notes (`v1.5.1-lb.8`)

Scope: [`lantabura/ui-ux/FEEDBACK-3.md`](../ui-ux/FEEDBACK-3.md). Plane's selling and promotion is hidden for every role, and
"What's new?" shows the fork's own release notes. All ids are of script `r9-branding.mjs`.

| #   | Criterion                                                                                                                          | Covered by                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | Admin and member: no GitHub star, no "Community", no bar under the sidebar; the "?" menu has three entries and the fork's version. | `shell-admin-*`, `shell-member-*`                                   |
| 2   | Billing is in no menu; its address ends on the general settings and never shows a price.                                           | `settings-nav`, `settings-billing-admin`, `settings-billing-member` |
| 3   | The address of the active cycles teaser ends on Home.                                                                              | `active-cycles`                                                     |
| 4   | Command palette (Ctrl+K and top bar): no forum, bug report or billing; documentation and shortcuts are found.                      | `palette-modal`, `palette-topbar`, `palette-settings`               |
| 5   | Neither "..." menu of a project offers Publish.                                                                                    | `project-menu-sidebar`, `project-menu-header`                       |
| 6   | Release notes: a dot until they are opened, newest first, nothing from plane.so, Escape closes, fits 375 px.                       | `notes-*`                                                           |
| 7   | Signed out: no advertising, terms or privacy, signing in works; an invalid invitation leads home.                                  | `auth-sign-in`, `auth-sign-up`, `auth-invitation`                   |
| 8   | Tab titles without the slogan; the served HTML has no preview image, address or account of Plane.                                  | `meta-title`, `meta-html`                                           |
| 9   | Home, board, project and profile settings: no visible link to Plane's site or social pages, documentation excepted.                | `links-*`                                                           |
| -   | No console errors.                                                                                                                 | `9-console`                                                         |

Manual: the error page, the maintenance page and the message for a deactivated account name the administrator; project
settings without any project; the Deactivate account dialog; a new user is saved with marketing consent `false`; the
wording of the newest release note.

## Failing criterion

A criterion that fails after an upgrade is a **stop** in the upgrade skill: report it, do not work
around it, ask the user. If upstream now ships the behaviour itself, that is an "overlap with upstream
features" decision (also the user's), compared against these criteria.
