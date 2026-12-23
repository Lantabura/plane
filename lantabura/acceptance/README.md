# Acceptance scripts

Playwright scripts that drive two (or three) real browsers against the **local stack** of the fork
([`lantabura/local/`](../local/README.md)): user A changes things through the Plane API, user B has the
board, settings page or peek open, and the script measures how long B needs to show the change, without a
reload. What each script covers is in [`CRITERIA.md`](CRITERIA.md).

The scripts change data of the seeded project (`Realtime Test`) and leave some of it behind (extra states,
labels, bulk work items). Use `dc down -v` and start again for a clean run. **Local only**: the password
is the public seed password `LocalOnly-123!`; never point `BASE_URL` at a real server.

## Run

The usual way, for a release or an upgrade: one fresh stack per browser, both browsers in parallel.

```bash
export WEB_IMAGE=ghcr.io/lantabura/plane-web:<tag> PROXY_IMAGE=ghcr.io/lantabura/plane-proxy:<tag> REALTIME_IMAGE=ghcr.io/lantabura/plane-realtime:<tag>
lantabura/acceptance/fresh-run.sh            # or: fresh-run.sh firefox
```

It starts the projects `plane-accept-chromium` (port `CHROMIUM_PORT`, 8091) and `plane-accept-firefox`
(`FIREFOX_PORT`, 8092) with empty databases, waits until the seed container has exited with 0 and realtime
answers, runs `run.sh <browser>` against each at the same time (logs `out/fresh-<browser>.log` and
`out/<browser>-<script>.log`, screenshots in `out/<browser>/`) and removes both stacks with their volumes.
`KEEP=1` leaves them running to look at a failure. Each run needs its own empty stack: the scripts leave data
behind, and two browsers on one database disturb each other's counts. On the dev laptop the whole run takes about 9 minutes
(about 2 to start the stacks), against about 40 for both browsers one after the other on one stack.

By hand, against a stack that is already up:

```bash
# 1. the stack of the version to test (see lantabura/local/README.md; here with other ports and images)
dc() { docker compose -p plane-lb-test -f lantabura/local/docker-compose.yml "$@"; }
export LB_PORT=8091 LB_URL=http://localhost:8091
export WEB_IMAGE=ghcr.io/lantabura/plane-web:<tag> PROXY_IMAGE=ghcr.io/lantabura/plane-proxy:<tag> REALTIME_IMAGE=ghcr.io/lantabura/plane-realtime:<tag>
dc up -d && docker wait "$(dc ps -aq seed)"   # 0 when the seed is done

# 2. the scripts (Node >= 18)
cd lantabura/acceptance
npm ci                                   # playwright-core only; browsers are not downloaded
node browsers.mjs                        # can Playwright start Chromium and Firefox? (run.sh does this too)
BASE_URL=http://localhost:8091 ./run.sh                # Chromium and Firefox, all scripts
BASE_URL=http://localhost:8091 ./run.sh firefox
BASE_URL=http://localhost:8091 BROWSER=firefox node r2.mjs      # one script, one browser
ONLY=guest,counts BASE_URL=... node smoke.mjs                   # some checks of smoke.mjs (ids in the file)
ONLY=peek BASE_URL=... node r7-comment.mjs                      # one part: page, peek, intake
```

`run.sh` writes one log per browser and script to `out/` (git-ignored, with the screenshots) and exits 1
when any check failed.

| Script                 | What                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rid.mjs`              | R-ID: Indonesian is the default (signed out, profile `en`), glossary words on a work item, language dropdown.                                                |
| `smoke.mjs`            | R1: filters, saved views, swimlanes, calendar, Gantt (highlight, hold while dragging), guest, column counts of unloaded pages.                               |
| `r2.mjs`               | R2 core: states, labels, cycles, modules, members, settings pages, burst of 10 changes costs at most 1-2 requests.                                           |
| `r3.mjs`               | R3 part 1 (`lb.4`): sidebar, removed member, Your Work, workspace views, estimates, default state, List highlight.                                           |
| `r7-comment.mjs`       | UI/UX round 2 (`lb.7`): files dropped on or pasted into a comment (page, peek, Intake), the submit gate with slow and failing uploads, links to attachments. |
| `r8-quick-actions.mjs` | The "..." menu of a work item (`lb.7.1`): Edit, Make a copy and Delete in board, list, calendar and spreadsheet; copies on top in every sorting.             |
| `r9-branding.mjs`      | Branding (`lb.8`): Plane's selling and promotion hidden for admin and member, redirects, release notes, signed-out pages, link preview.                      |
| `repro.mjs`            | The original R2 bug (a card moved into a state B has never seen): before/after screenshots. Evidence, not part of `run.sh`.                                  |
| `load.mjs`             | Page load only: counts page errors on B. Handy to compare two images.                                                                                        |
| `fresh-run.sh`         | Fresh stack per browser, both browsers in parallel, stacks removed at the end (see Run).                                                                     |
| `browsers.mjs`         | Pre-flight: Playwright can start each browser. No stack needed; `run.sh` runs it first.                                                                      |
| `debug/`               | One-off investigation scripts used while building R2 (`dbg*`, `probe*`). Not acceptance; kept as examples.                                                   |

## Browsers

`node browsers.mjs [chromium|firefox|both]` starts and closes each browser and prints `ok` or `MISSING`; it
needs no stack. `run.sh` runs it first and exits 2 when a browser is missing.

- **Chromium**: the system binary is used (`/usr/bin/chromium`, `chromium-browser`, `google-chrome`, or
  `CHROMIUM_PATH`). Without one, `npx playwright install chromium` and Playwright's own build is used.
- **Firefox**: Playwright's own build. On the dev laptop it is installed at
  `~/.cache/ms-playwright/firefox-1495`, which belongs to `playwright-core@1.56.1`, the pinned version.
  Elsewhere: `npx playwright@1.56.1 install firefox` (always with the version). If you change the pinned version, the revision
  changes too.

## Environment

`BASE_URL` (default `http://localhost:8080`), `BROWSER` (`chromium`|`firefox`), `CHROMIUM_PATH`,
`WORKSPACE` (`lantabura-local`), `PROJECT` / `PROJECT_NAME` (found by name when unset), `PASSWORD`, `OUT`,
`VH` (viewport height), `ONLY` (comma separated check ids). Details in the header of `lib.mjs`.

## Reading a result

- A line is `PASS|FAIL  <id>  <what>  <detail>`; timings are seconds until B showed the change. A pass
  needs 3.5 s or less (SPEC: 3 s plus the 1.5 s poll interval).
- Console messages that are not the fork's doing are ignored (`isIgnoredConsole` in `lib.mjs`): Firefox's
  "connection interrupted while the page was loading" for a closed event stream, fonts that need the
  internet, 40x answers a guest gets, and React #418 on load. If a new kind of noise shows up, a failing
  `*-console` check lists the first messages: decide whether it belongs to upstream before ignoring it.
- A single FAIL on a slow machine can be a flake: run that script again once. A repeated FAIL is a real
  failure and the upgrade stops there.

## Manual checks

What cannot be scripted (mouse drag, typing while a remote save arrives, two sessions of one user,
stopping `realtime`) is listed per criterion in `CRITERIA.md`. The upgrade skill asks for them in the
report as "done / not done".
