# Status of the fork

The living state of the Lantabura fork: what runs, what is next, what waits for a decision. **Update this file in
the same commit as the change it describes** (a release, a decision, a cleanup), and on every deploy (RUNBOOK C.6).
Last update: 2026-12-12.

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
| Rollback        | `lb.3` → `lb.2` with `release/swap.sh` (RUNBOOK "Rollback"); no restore needed                   |

The branch `lantabura/v1.5.1-realtime` is ahead of the live commit only with tooling and docs (skill, checks,
acceptance scripts, runbook): nothing under `apps/` or `packages/` changed, so an image built from it would equal
`lb.3`. They line up again with `lb.4`.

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

1. **Cleanup, Tuesday 2026-12-15**, if logs, health and users are fine: delete the old Coolify resource
   `plane-realtime` (service 7) and the Coolify file volumes 5–8 (`deploy/first-deploy-lb1.md`, "Cleanup"). Check
   each volume first; delete only with the user's OK **per volume**. **Never delete `local_file_volumes` id 4: it
   is the minio uploads directory.**
2. **`lb.4` = R3** (pages outside a project), in this priority order: sidebar project list, Your Work, the UX when
   a member is removed from a project (toast, `en` and `id` strings), workspace views, estimates and the default
   state, Intake, project detail, views, pages, Home, the Pages list. Carried over from R2: estimates change
   through `bulk_update` (no `updated_at`, needs a checksum like members), and setting the default state uses
   `.update()` (skips `updated_at`). Grill the scope with the user before starting.
3. Release `lb.4` with `deploy/RUNBOOK.md` (first real use of the `release/` scripts; `lb.3` used the same logic
   from `/root/lb3/` on the server).

## Waiting for the user

- **Dumps:** 7 on the NAS, the policy keeps 5. The two oldest (2026-12-11, before the migration test) wait for the
  user's OK to delete.
- **Unknown data on the NAS:** `/mnt/data` (3.6 TB) is about 3 % used, about 100 GB more than the known
  `plane/backups` and `plane/uploads` (6.5 GB). Not inspected yet (a server step).
- **Uploads have no backup:** `/mnt/data/plane/uploads` sits on the same disk as the dumps, with no scheduled copy
  elsewhere.
- Staging check by the user after each release: `lb.3` criteria 1 (new state), 3 (new label), 5 (new member) in
  two browsers.

## Known gaps

- No acceptance script covers the List layout highlight (upstream changed the List rows in `v1.5.2-rc1`).
- R1 criteria 1–9 (`acceptance/CRITERIA.md`) are checked by hand.
- `deploy/release/*.sh` were rewritten from the `lb.3` scripts and not yet run on the server.
- Guests may receive ids of work items they cannot read (accepted, `SPEC.md`).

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
