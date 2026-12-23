# UI/UX feedback, round 3 (release `lb.8`)

Scoped with the owner on 2026-12-23. Work branch `lantabura/ui-ux-feedback`. Round 2: `FEEDBACK-2.md`.
`lb.8` holds only this. Status: approved by the owner (2026-12-23), deploy planned for 2026-12-24.

## Request and scope

The fork is an internal tool that is never sold. Hide what Plane shows for its own business, for every role, admins
included, with no switch to bring it back:

- **Hide:** selling (prices, plans, upgrades, sales) and promotion (GitHub star, forum, social media, changelog).
- **Keep:** the name and logo "Plane" (it is open about the office using an open source tool), the documentation
  links and the "Welcome to Plane" tour.

In place of Plane's changelog comes our own, written for people who are not technical. Only the `web` image changes
in behaviour: no backend change, no new grants.

## A. Hidden or changed

| #   | Where                                               | Result                                                                                       |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Top bar: "Star us on GitHub"                        | Gone                                                                                         |
| 2   | Sidebar: "Community" and its price modal            | The whole bottom bar is gone                                                                 |
| 3   | Settings: "Billing & Plans"                         | Gone from the sidebar, mobile menu and command palette; the URL redirects to General         |
| 4   | "?" menu                                            | Contact sales and Forum gone; Documentation, Keyboard shortcuts, What's new, version stay    |
| 5   | Command palette                                     | Forum and Report a bug gone; Documentation stays                                             |
| 6   | `/<workspace>/active-cycles` teaser                 | The URL redirects to Home                                                                    |
| 7   | Sign-in and sign-up                                 | "Join 10,000+ teams", the company logos and the Terms / Privacy sentence gone, no substitute |
| 8   | Invalid invitation page                             | "Star us on GitHub" and "Join our community" gone                                            |
| 9   | Project settings without a project                  | "Learn more about projects" (plane.so) gone                                                  |
| 10  | Error page, maintenance page, "account deactivated" | Plane's e-mail, status page and X account gone; the text says to contact the administrator   |
| 11  | Tab title and link preview                          | "Plane" without the slogan, promotional image, `app.plane.so` URL and X account              |
| 12  | Deactivate account dialog                           | The words about billing are gone                                                             |
| 13  | Onboarding                                          | New users are saved with marketing e-mail consent `false` (it was silently `true`)           |
| 14  | "Publish project" in both project "..." menus       | Gone. Staging had no published project, past or present (read-only query, 2026-12-23)        |

The "Docs" buttons on settings pages stay. Teasers that never render in this version (bulk operations banner, "Pro"
badges in estimates, features and sidebars) are left alone and guarded by the check in C.

## B. Release notes in the app

- "?" menu → "What's new?" opens our own window: a list of releases, newest first.
- Each release: name and date ("Pembaruan 8 · 24 Desember 2026"), one sentence of summary, then points under
  "Baru", "Lebih baik" and "Diperbaiki". Text only, in Indonesian, about what a user can do now. No component names,
  file names or commit language.
- Each release folds open and closed (2026-12-23, after the first manual test). The newest one is open; a closed one
  still shows its name, date and summary. The window starts with 5 releases and adds 5 more on scrolling down or with
  "Load more". The points of a release are only built when it is opened. The texts are part of the app, about 5 KB, so
  nothing is fetched from the server.
- A small dot on the "?" icon until the window was opened for the newest release. Remembered per browser.
- The "?" menu shows `v1.5.1-lb.8` instead of `v1.5.1`.
- Earlier releases are written too: `lb.1`, `lb.2`, `lb.3`, `lb.4.1`, `lb.5`, `lb.6`, `lb.7.1` (`lb.4` and `lb.7`
  were never deployed).
- **Rule for every release, patches included:** the note is drafted first and the owner approves the wording before
  the images are built. It goes into RUNBOOK A.

## C. Staying hidden after an upgrade

- A new check, `lantabura/checks/branding.ts`, in CI and in the upgrade skill. It fails when a new file uses the
  upgrade components, when a new link to Plane's commercial or social pages appears, when a dormant teaser could wake
  up, or when a hide is undone.
- `build-images.sh` refuses a release whose number has no release note.
- `lantabura/acceptance/r9-branding.mjs`, in `run.sh`: the elements of A are absent, the redirects work, the release
  notes open and the dot goes away.

## Technical contract

- New code in `apps/web/lantabura/branding/` and `apps/web/lantabura/release-notes/`. Upstream edits are marked
  `lantabura:` and listed in `upstream-touchpoints.yml`. Prefer swapping one import; never comment upstream code out.
- Billing: `access: []` in `packages/constants/src/settings/workspace.ts` hides every entry; a one-line `clientLoader`
  re-export in the page does the redirect. The same line serves `active-cycles`. If the build refuses the re-export,
  use the pattern of `app/routes/redirects/core/`.
- The release notes are one typed data file, the single source for the window, the dot and the version in the menu.
- Interface text (headings, buttons) goes into `packages/i18n` for all locales; the notes themselves are Indonesian
  only.
- Unit tests for the order and shape of the notes, the "seen" state and the check. Full acceptance on both browsers.

## Decided after the first test (2026-12-23)

- Release numbers never restart, also when the fork moves to a newer Plane: `lb.8`, then `lb.9`.
- "Work in all dimensions." on the sign-in page stays: one upstream file less to touch.

## Not in `lb.8`

- **After `lb.8` is stable, own server step:** e-mail templates without Plane's logo and social icons, and no demo
  project in new workspaces (both mount files into the official backend containers). E-mail subjects stay.
- **Telemetry:** to be switched off in God mode → General. Needs no release.
- **Left alone:** God mode, `/spaces`.
- Files other than images dropped on the description: waits for the team's opinion.
