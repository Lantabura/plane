# Status of the fork

The living state of the Lantabura fork: what runs, what is next, what waits for a decision. **Update this file in
the same commit as the change it describes** (a release, a decision, a cleanup), and on every deploy (RUNBOOK C.6).
Last update: 2026-12-16.

## Live on staging

| What            | Value                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Release         | `v1.5.1-lb.3`, since 2026-12-12 about 09:05 UTC                                                  |
| Source commit   | `b346a00f6a`, git tag `v1.5.1-lb.3`                                                              |
| Fork images     | `ghcr.io/lantabura/plane-{web,proxy,realtime}:v1.5.1-lb.3` (public packages)                     |
| Official images | `makeplane/*:${APP_RELEASE}`, `APP_RELEASE=v1.5.1` in the Coolify environment                    |
| Server          | Coolify service id 6, uuid `rq9vi9ymq7vqo6yl7iq2qv2g`, host `192.168.1.200`                      |
| URL             | `https://plane.itlantabura.my.id`; Coolify at `https://server.itlantabura.my.id`                 |
| Last dump       | `/mnt/data/plane/backups/plane-20261212-090312-pre-lb3.dump` (with mounts, images, compose next) |
| Scheduled dumps | Coolify → plane → `plane-db` → Backups: daily 00:00 WIB keep 7, Sunday 01:00 WIB keep 4          |
| Rollback        | `lb.3` → `lb.2` with `release/swap.sh` (RUNBOOK "Rollback"); no restore needed                   |

The branch `lantabura/v1.5.1-realtime` is ahead of the live commit only with tooling and docs (skill, checks,
acceptance scripts, runbook): nothing under `apps/` or `packages/` changed, so an image built from it would equal
`lb.3`. They line up again with `lb.4.1`.

## Releases

| Release | Source       | Deployed              | Content                                                                                 |
| ------- | ------------ | --------------------- | --------------------------------------------------------------------------------------- |
| `lb.1`  | `5f99b8a819` | 2026-12-11            | R1: realtime service, boards, peek, notifications; Caddy config into the images         |
| `lb.2`  | `671693ff9b` | 2026-12-11 12:37 UTC  | R-ID: Indonesian terms, Indonesian by default (`UPDATE profiles` ran once, 3 ids saved) |
| `lb.3`  | `b346a00f6a` | 2026-12-12 ~09:05 UTC | R2 core: states, labels, cycles, modules, members; session recheck, counts, Gantt, CI   |

Each release has an annotated git tag `v1.5.1-lb.<N>` on its source commit. `lb.1` and `lb.2` were tagged
afterwards (2026-12-12) from the `org.opencontainers.image.revision` label of their images, with the commit date as
tag date so they sort below `lb.3`. Before the fork the service ran the official images (`deploy/compose.current.yml`).

## Next

1. **`lb.4.1` = R3 part 1** (scope grilled with the user on 2026-12-16), built on branch `lantabura/lb4`,
   tested locally, **not deployed yet**. `lb.4` (tag and images on GHCR, `7c24f65749`) is never deployed: the
   user's manual test found Home flickering on every project event (the store's project fetch sets its loader),
   fixed in `lb.4.1` (tag on `3090551dfb`), the name the user chose. CI was red on that commit only because
   the unit tests could not resolve `@/services/project` (no path aliases in CI); `5b092846b4` loads it on demand
   and is green. The images are unaffected: the app build resolves the alias. The release scripts accept `lb.<N>.<M>` for such fixes. Content:
   - sidebar project list; the toast and redirect when this user loses a project (`project-sync.ts`);
   - Your Work (assigned, created, subscribed), workspace views (list, filters, work items), the project
     view list (`page-sync.ts`);
   - estimates and the default state: server checksums (`checksum-watch.ts`), because `bulk_update` and
     `QuerySet.update` skip `updated_at`. **Needs new grants** (`estimate_points.key, value`,
     `states."default"`): RUNBOOK C.2 on deploy;
   - acceptance script `r3.mjs` (includes the List layout highlight); the stream closes on `pagehide`.
   - Release with `deploy/RUNBOOK.md`: first real use of the `release/` scripts (`lb.3` used the same
     logic from `/root/lb3/` on the server). Each server step only with the user's permission.
2. **`lb.5` = R3 part 2:** Intake, project detail, views (filters of an open project view), pages, Home,
   the Pages list. Deferred (user, 2026-12-16): automating the R1 criteria 1–9.

## Done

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
- `deploy/release/*.sh` were rewritten from the `lb.3` scripts and not yet run on the server.
- Guests may receive ids of work items they cannot read (accepted, `SPEC.md`).
- `lb.4`: a remote change of a workspace view's display filters (layout, order) is not applied, only its
  filters; Your Work and workspace views do not run the safety net for unknown states or labels.

## Branches and tags

| Ref                              | Where      | What                                                                 |
| -------------------------------- | ---------- | -------------------------------------------------------------------- |
| `lantabura/v1.5.1-realtime`      | origin     | **The fork.** Releases are built from it. Never merged into upstream |
| `lantabura/upgrade-skill`        | origin     | Where the upgrade skill and runbook were built; equal to the fork    |
| tags `v1.5.1-lb.1` to `lb.3`     | origin     | Source commit of each release; `lb.3` is live                        |
| `lantabura/v1.5.2-rc1-realtime`  | one laptop | Proof of concept of the upgrade skill. **Never deploy** (RC)         |
| `lantabura/r2`, `lantabura/r2-*` | one laptop | Old work branches, merged into the fork                              |

## Access a maintainer needs

No secret belongs in this repository. Ask the owner for:

- Membership of the GitHub organization **Lantabura** with write access (push the branch and tags).
- A GitHub token with `write:packages` to push images to GHCR (`docker login ghcr.io`). The current one is a
  30-day token; check its expiry.
- SSH to `lantabura-staging@192.168.1.200` (only from the office LAN) with `sudo`, or a Coolify account; the
  Coolify web terminal (Terminal → `localhost`) runs as root and works when SSH does not.
- The production database dump, if needed for a local test, is copied to the machine by the owner (a server
  step).
