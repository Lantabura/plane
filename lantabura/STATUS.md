# Status of the fork

The living state of the Lantabura fork: what runs, what is next, what waits for a decision. **Update this file in
the same commit as the change it describes** (a release, a decision, a cleanup), and on every deploy (RUNBOOK C.6).
Last update: 2027-01-02 (Cicle data moved into staging; Dicicle paused).

## Live on staging

| What            | Value                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| Release         | `v1.5.3-lb.9`, since 2026-12-24 08:04 UTC                                                                        |
| Source commit   | `f90d169be9`, git tag `v1.5.3-lb.9`                                                                              |
| Fork images     | `ghcr.io/lantabura/plane-{web,proxy,realtime}:v1.5.3-lb.9` (public packages)                                     |
| Official images | `makeplane/*:${APP_RELEASE}`, `APP_RELEASE=v1.5.3` in the Coolify environment                                    |
| Server          | Coolify service id 6, uuid `rq9vi9ymq7vqo6yl7iq2qv2g`, host `192.168.1.200`                                      |
| URL             | `https://plane.itlantabura.my.id`; Coolify at `https://server.itlantabura.my.id`                                 |
| Last dump       | `/mnt/data/plane/backups/plane-20261224-080016-pre-v1.5.3-lb.9.dump` (mounts, images, compose)                   |
| Scheduled dumps | Coolify → plane → `plane-db` → Backups: daily 00:00 WIB keep 7, Sunday 01:00 WIB keep 4                          |
| Rollback        | `v1.5.3-lb.9` → `v1.5.1-lb.8` with `release/swap.sh` (RUNBOOK "Rollback"); no restore needed (no new migrations) |

The branch `lantabura/v1.5.3-realtime` holds `lb.9`, the live release.

## Releases

| Release  | Source       | Deployed              | Content                                                                                    |
| -------- | ------------ | --------------------- | ------------------------------------------------------------------------------------------ |
| `lb.1`   | `5f99b8a819` | 2026-12-11            | R1: realtime service, boards, peek, notifications; Caddy config into the images            |
| `lb.2`   | `671693ff9b` | 2026-12-11 12:37 UTC  | R-ID: Indonesian terms, Indonesian by default (`UPDATE profiles` ran once, 3 ids saved)    |
| `lb.3`   | `b346a00f6a` | 2026-12-12 ~09:05 UTC | R2 core: states, labels, cycles, modules, members; session recheck, counts, Gantt, CI      |
| `lb.4`   | `7c24f65749` | never                 | R3 part 1; replaced by `lb.4.1` before deploy (Home flickered on project events)           |
| `lb.4.1` | `3090551dfb` | 2026-12-16 08:10 UTC  | R3 part 1: sidebar, removed member, Your Work, workspace views, estimates, default state   |
| `lb.5`   | `27209c3953` | 2026-12-17 01:18 UTC  | R3 part 2: Intake, project detail, open views, Pages, Home recents, safety net             |
| `lb.6`   | `871420ecd8` | 2026-12-20 ~08:30 UTC | UI/UX round 1: drop overlays, multi-file drop, text files, attachment lightbox             |
| `lb.7`   | `6f169b09c1` | never                 | UI/UX round 2: files in comments, attachment links, Intake; replaced by `lb.7.1`           |
| `lb.7.1` | `d435c59fb8` | 2026-12-23 10:02 UTC  | `lb.7` plus Edit and Make a copy save from the "..." menu (upstream bug); copies on top    |
| `lb.8`   | `58ab5a2548` | 2026-12-23 13:14 UTC  | UI/UX round 3: Plane's commercial interface hidden, own release notes in "What's new?"     |
| `lb.9`   | `f90d169be9` | 2026-12-24 08:04 UTC  | Upgrade to Plane `v1.5.3`; UTF-16 text attachments; three upstream fixes replace fork code |

Each release has an annotated git tag `<plane tag>-lb.<N>` on its source commit. `lb.1` and `lb.2` were tagged
afterwards (2026-12-12) from the `org.opencontainers.image.revision` label of their images, with the commit date as
tag date so they sort below `lb.3`. Before the fork the service ran the official images (`deploy/compose.current.yml`).

## Next

All planned phases for v1.5.1 (R1, R-ID, R2, R3) are live since `lb.5`. UI/UX round 2 is live since
`lb.7.1` and round 3 since `lb.8` (both 2026-12-23); Plane `v1.5.3` since `lb.9`; later feedback goes to `lb.10`. Release numbers never restart, also
on a newer Plane.

1. **UI/UX feedback, round 4**, for `lb.10`: asked by the owner on 2027-01-02, scope still to be agreed.
2. **E-mail templates and demo project** (`ui-ux/FEEDBACK-3.md`, "Not in `lb.8`"): after `lb.9` is stable, its own server
   step.
3. **Dicicle data into Plane**: paused on 2027-01-02 until the UI/UX round is done ([`migrations/dicicle.md`](migrations/dicicle.md)).

Kept for later (the user, 2026-12-17: "maybe in the future"), not new realtime features:

- **Upstream's check for untranslated texts** (`pnpm --filter=@plane/i18n check:hardcoded`) as a sixth fork check, and the
  two English texts of `lb.8` it finds (`upgrades/v1.5.3.md`, "Checks"). Agreed 2026-12-24, for a later release.
- **Asia/Jakarta (GMT+7) as the default time zone of new accounts and new workspaces**, instead of Plane's `UTC`
  (`User.user_timezone`, `Workspace.timezone`; a new project takes its workspace's zone). Asked by the user on
  2026-12-29, after every existing account and workspace on staging was set by hand in the database. The defaults
  live in the API, which runs the official `makeplane/plane-backend` image, so first choose where the change goes:
  the web app, a database step, or an own backend image.
- **Uploads backup to another place:** `/mnt/data/plane/uploads` (about 6.5 GB) and every dump sit on the same
  NAS disk (see Known gaps).
- **Automating the R1 criteria 1–9** (`acceptance/CRITERIA.md`), deferred since 2026-12-16; checked by hand now.
- **The `lb.5` gaps** listed under Known gaps (snoozed intake wake-up, page names in Recents, quick add and
  Recents, Recents' 20 entries, requests per burst on an open intake item).

## Done

- **Cicle data on staging, 2026-12-29** ([`migrations/cicle.md`](migrations/cicle.md)): a new workspace with 9 private projects, 231
  work items and 1,607 comments, equal to the source. All accounts, workspaces and projects are on `Asia/Jakarta` since that day.
  The temporary export (3.6 GB) on the server waits for the owner's OK to delete.

- **`lb.9` live, 2026-12-24** (upgrade to Plane `v1.5.3`, report in [`upgrades/v1.5.3.md`](upgrades/v1.5.3.md)). Scheduled by the owner
  for 15:00 WIB. C.0–C.5 as root over SSH: dump `plane-20261224-080016-pre-v1.5.3-lb.9.dump` (4.4 MB, 110 tables), no
  grants (C.2 skipped), swap diff the three image lines and `NUM_PROXIES`, `APP_RELEASE` in `.env` `v1.5.3`, API down 117 s
  (08:02:50–08:04:47 UTC), 13 containers healthy, no migrations, only the anonymous minio volume differs, the 46 proxy
  errors are from while `api` started. The API sees the visitor's address behind Cloudflare.
  `plane-20261220-082511-pre-v1.5.1-lb.6.dump` was deleted with the owner's OK; three are left (`pre-v1.5.3-lb.9`,
  `pre-v1.5.1-lb.8`, `pre-v1.5.1-lb.7.1`).

- **`lb.8` live, 2026-12-23** (UI/UX round 3, `ui-ux/FEEDBACK-3.md`). Acceptance passed in Chromium (219) and Firefox
  (211), CI green. C.0–C.5 as root over SSH: dump `plane-20261223-131148-pre-v1.5.1-lb.8.dump` (4.4 MB, 110 tables), no
  grants (C.2 skipped), swap diff the three image lines only, API down 120 s (13:12:28–13:14:28 UTC), 13 containers
  healthy, only the anonymous minio volume differs. The note in the app says 24 December: the deploy moved a day
  forward after the images were pushed, and the owner chose to leave it. `plane-20261217-011536-pre-v1.5.1-lb.5.dump` was deleted
  with the owner's OK; three are left (`pre-v1.5.1-lb.8`, `pre-v1.5.1-lb.7.1`, `pre-v1.5.1-lb.6`).
- **`lb.7.1` live, 2026-12-23** (UI/UX round 2 and the "..." menu fix; `lb.7` was skipped). Scheduled by the owner for
  17:00 WIB. C.0–C.5 as root over SSH: dump `plane-20261223-091601-pre-v1.5.1-lb.7.1.dump` (4.4 MB, 110 tables), no
  grants (C.2 skipped), swap diff the three image lines only, API down 115 s (10:00:22–10:02:17 UTC), 13 containers
  healthy, only the anonymous minio volume differs, the 43 proxy errors are 502s while `api` started.
  `plane-20261216-080542-pre-v1.5.1-lb.4.1.dump` was deleted with the owner's OK; three are left (`pre-v1.5.1-lb.7.1`,
  `pre-v1.5.1-lb.6`, `pre-v1.5.1-lb.5`).
- **Faster acceptance, 2026-12-20** (`430d0a18dd`, `0b79358559`): `acceptance/fresh-run.sh` runs both browsers in
  parallel, each on its own fresh stack, and waits for the seed with `docker wait`; the scripts wait for a quiet
  network instead of Playwright's `networkidle`. That wait never came (the `/realtime/events` stream stays open)
  and so ran its 30 s every time. Result: about 9 minutes instead of about 39, all scripts on both browsers. The
  owner decided the full set always runs on both browsers: no tiers, no skipped scripts. A rare flake (a request
  cut off while the page changes) is handled by the existing rule: repeat that script once.
- **Staging check of `lb.6` by the user, 2026-12-20:** fine. The oldest release dump
  `plane-20261212-090312-pre-lb3.dump` was deleted with their OK; three are left (`pre-v1.5.1-lb.6`,
  `pre-v1.5.1-lb.5`, `pre-v1.5.1-lb.4.1`). Coolify is at 4.7.13 (noted in RUNBOOK C.3).
- **`lb.6` deployed, 2026-12-20** (UI/UX feedback round 1, `ui-ux/FEEDBACK-1.md`: drop overlays on the work item
  description and attachments, up to 10 files per drop, dropped images on their own line, text files can be
  attached, attachment preview in a lightbox, no stuck upload row). Acceptance on the clean stack `plane-lb6-fresh`
  passed in Chromium and Firefox (211 checks, `r6-drop.mjs` and `r6-preview.mjs` new, with CDP drags); the user's
  manual test passed after three rounds of fixes. CI green on `871420ecd8`. C.0–C.5 as root through the Coolify
  web terminal (the user was at home, no SSH; driven over the Chrome DevTools protocol): dump
  `plane-20261220-082511-pre-v1.5.1-lb.6.dump` (4.4 MB, 110 tables), no grants (C.2 skipped), swap diff the three
  image lines plus 14 `coolify.version` labels (Coolify 4.7.11 → 4.7.13, nothing else), restart dispatched
  08:28:39 UTC, about 2 min until all healthy (not timed exactly). `post.sh`: 13 containers healthy, 3 images on
  `v1.5.1-lb.6`, mounts differ only in minio's anonymous `/data`; the realtime error lines were the API start.
  Checked in the browser on staging: both drop overlays, the lightbox (1/11, no download), no console errors.

- **Staging check of `lb.5` by the user, 2026-12-17:** fine. The manual dump `plane-20261211-123504.dump`
  (before `lb.2`, not a Coolify dump) was deleted with their OK; three release dumps are left (`pre-v1.5.1-lb.5`,
  `pre-v1.5.1-lb.4.1`, `pre-lb3`). Coolify's own dumps (`coolify/plane-db/`, 7 files) are separate and untouched.
- **`lb.5` deployed, 2026-12-17** (R3 part 2: Intake, project detail, open views with unsaved changes kept and a
  toast, Pages list and open page, Home recents by last visit, the safety net on Your Work and workspace views;
  server: page checksum with private pages to the owner only, `intake_issues` poll). Acceptance on the clean
  stack `plane-lb5-test` passed in Chromium and Firefox (124 checks, `r5.mjs` new); the user's manual test
  passed. C.0–C.5 as root over SSH: dump `plane-20261217-011536-pre-v1.5.1-lb.5.dump` (4.4 MB, 110 tables),
  grants C.2 (`pages`, `intake_issues`; 22 grants, SELECT only), swap diff only the three image lines,
  restart 01:16:22 UTC, API and realtime answering 01:18:30 UTC (about 2 min). `post.sh`: 13 containers
  healthy, 3 images on `v1.5.1-lb.5`; the error lines were the health polling during the API start.
- **Staging check of `lb.4.1` by the user, 2026-12-16:** stable. The oldest release dump
  `plane-20261211-120344.dump` was deleted with their OK; three are left (`pre-v1.5.1-lb.4.1`, `pre-lb3`,
  `20261211-123504`).
- **`lb.4.1` deployed, 2026-12-16** with the `release/` scripts for the first time (C.0–C.5 as root over SSH):
  dump `plane-20261216-080542-pre-v1.5.1-lb.4.1.dump` (4.4 MB, 110 tables), grants C.2 (`estimate_points.key,
value`, `states."default"`), swap, restart 08:08:37 UTC, API answering 08:10:47 UTC (about 2 min). Coolify had
  moved to 4.7.11, so the generated compose also changed 14 `coolify.version` labels and added 14
  `stop_grace_period: 30s` (RUNBOOK C.3). `post.sh` stopped waiting too early (two containers up); fixed to
  wait for all containers and the API.

- **Cleanup, 2026-12-16** (`deploy/first-deploy-lb1.md`, "Cleanup log"): service 7 `plane-realtime`, Coolify file
  volumes 5–8 and their files, six orphan Docker volumes, four old dumps. Only `local_file_volumes` id 4 (minio
  uploads) is left. The rollback to the official images no longer works as written.
- **Scheduled backups, 2026-12-16:** two Coolify backup schedules on `plane-db` (daily keep 7, weekly keep 4). The
  Coolify backup folder of `plane-db` is a symlink to `/mnt/data/plane/backups/coolify/plane-db` (the NAS disk is
  the primary copy). A test run produced a dump that `pg_restore --list` reads (110 tables).
- **`/mnt/data` inspected, 2026-12-16:** the other ~87 GB are private NAS shares (`nas/`) and another app
  (`storage`, `mariadb`, `redis`). Not Plane's; never touch.
- **Old GHCR token revoked, 2026-12-16** by the owner. The 30-day `write:packages` token stays for `lb.4`.

## Waiting for the user

- **Uploads have no copy elsewhere:** `/mnt/data/plane/uploads` (6.5 GB) and every dump sit on the same disk
  (`/dev/sda1`, a 3.6 TB USB HDD in the same server; the system SSD is `nvme0n1`). Coolify backs up only the
  database. Deferred until after `lb.4`; the destination (laptop, another
  disk, S3) is open.
- Staging check by the user after each release: `lb.3` criteria 1 (new state), 3 (new label), 5 (new member) in
  two browsers.

## Known gaps

- R1 criteria 1–9 (`acceptance/CRITERIA.md`) are checked by hand.
- Guests may receive ids of work items they cannot read (accepted, `SPEC.md`).
- `lb.4` gaps (workspace view display filters, safety net outside the board) are closed in `lb.5`.
- `lb.5`: the automatic wake-up of a snoozed intake item (`QuerySet.update`) sends no event (the Open tab
  already treats a passed `snoozed_till` as pending); page names in Home's Recents do not follow; a work item made with quick add on a board does not
  enter Recents (only the create modal records a visit); Recents holds the server's 20 entries by first visit; an open
  intake item may cost up to 6 requests per burst (list, item, four sections).

## Branches and tags

| Ref                                         | Where      | What                                                                                       |
| ------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------ |
| `lantabura/v1.5.1-realtime`                 | origin     | The fork up to `lb.8`, kept for rollback                                                   |
| `lantabura/v1.5.3-realtime`                 | origin     | **The fork.** Releases are built from it. Never merged into upstream                       |
| `lantabura/upgrade-skill`                   | origin     | Where the upgrade skill and runbook were built; merged into the fork                       |
| `lantabura/cycle-migration`                 | origin     | Documents only: `migrations/` and the notes above. To be merged into the fork with `lb.10` |
| `lantabura/ui-ux-feedback`                  | origin     | Work branch of `lb.6` to `lb.8`; merged into the fork                                      |
| tags `v1.5.1-lb.1` to `lb.8`, `v1.5.3-lb.9` | origin     | Source commit of each release; `lb.9` is live                                              |
| `lantabura/v1.5.2-rc1-realtime`             | one laptop | Proof of concept of the upgrade skill. **Never deploy** (RC)                               |
| `lantabura/r2`, `lantabura/r2-*`            | one laptop | Old work branches, merged into the fork                                                    |

## Access a maintainer needs

No secret belongs in this repository. Ask the owner for:

- Membership of the GitHub organization **Lantabura** with write access (push the branch and tags).
- A GitHub token with `write:packages` to push images to GHCR (`docker login ghcr.io`). The current one is a
  30-day token; check its expiry.
- SSH to `lantabura-staging@192.168.1.200` (only from the office LAN) with `sudo`, or a Coolify account; the
  Coolify web terminal (Terminal → `localhost`) runs as root and works when SSH does not.
- The production database dump, if needed for a local test, is copied to the machine by the owner (a server
  step).
