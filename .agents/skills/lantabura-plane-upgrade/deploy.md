# Deploy

**Only after the user's explicit permission, and every server step needs its own.** The server is production.
The procedure is [`lantabura/deploy/RUNBOOK.md`](../../../lantabura/deploy/RUNBOOK.md) (laptop A, push B, server
C, with the scripts in `lantabura/deploy/release/`); this file lists what an **upgrade** changes compared with the
routine `lb.<N>` release the RUNBOOK describes. Release candidates and
pre-releases are never deployed.

## Before you ask for permission

Tell the user, plainly:

- Which kind of rollback applies (section "Rollback" below), from the migrations diff and the `migrator` log of
  verify.md section 3. With new migrations, say plainly that going back loses everything written since the dump.
- Downtime: Coolify recreates every container of the service, about 2 minutes, plus the time of new migrations.
- What is deployed: the tag, the report (`lantabura/upgrades/<tag>.md`), the migrations (list them), what the
  tests and acceptance showed, what was not done (manual checks), the open questions.
- Which steps need which permission: pushing the branch, pushing the three images, then each server step.

Do not ask while a stop is unresolved or while the overlap question (SKILL.md section 6) is open.

## Steps (adapt the RUNBOOK; ask before each group)

1. **Push** (RUNBOOK B): the branch, the images (`lantabura/scripts/build-images.sh <N> --push` needs a clean
   tree and never overwrites a tag), the git tag `<tag>-lb.<N>`, and check the packages are public.
2. **Back up and pull (RUNBOOK C.0, C.1):** `pre.sh` dumps to the NAS disk `/mnt/data/plane/backups` (never the
   system disk), checks the dump with `pg_restore --list`, records mounts, generated compose and images, and pulls
   the new images, the official ones of the new Plane version included. The dump is mandatory, also without new
   migrations. Stop if it does not print `PRE-OK`. `FROM` and `TO` each carry their own Plane version
   (`FROM=<BASE>-lb.<M> TO=<tag>-lb.<N>`).
3. **Grants (RUNBOOK C.2):** apply `apps/realtime/sql/grants.sql` and `verify.sql`. It is idempotent and safe
   before the swap. If the new grants reference a table or column the old schema does not have yet, apply
   them **after** the migrations ran (a missing column fails the whole file, it is in one transaction).
4. **Swap the compose (RUNBOOK C.3):** `swap.sh` changes the three `ghcr.io/lantabura` tags **and** `APP_RELEASE` in one
   transaction. They belong together: `web`, `proxy` and `realtime` have their own tag, every other Plane service
   follows `APP_RELEASE`. It changes no other setting except a missing `NUM_PROXIES`: any other difference between
   `lantabura/deploy/compose.yml` of the old and the new branch must be added to `swap.php` and tested before the deploy.
   After any change of `swap.php`, offer a dry run on the server first (read-only, its own permission): count in `tinker`
   what the script looks for, and save nothing.
   Before the restart check two things: the diff it prints (images, environment, volumes), and `APP_RELEASE` in the
   `.env` next to the generated compose, because the official images are written as `${APP_RELEASE:-...}` and do not
   show in the diff. Then restart (RUNBOOK C.4).
5. **Wait for the migrator** to finish (`docker logs` of the migrator container; the stack starts after it).
   A failed migration is a stop: do not retry blindly; report, and the way back is the restore below. Compare the log
   with what you told the user (which migrations, or "No migrations to apply").
6. **Post-deploy checks (RUNBOOK C.5, `post.sh`):** all containers healthy, `mounts | diff` against the saved list,
   `/realtime/health` ok, `/realtime/events` answers 204 when logged out, one hashed asset has
   `Cache-Control: ... immutable`, boards load, and the acceptance list of SPEC section 5 with two accounts.
   Tabs open before the swap run old frontend code until reloaded. Check that the API sees the visitor's address: send one
   request to `/auth/email-check/` from outside, then look for your own public address in
   `docker exec plane-redis-<uuid> valkey-cli --scan --pattern '*throttle_*'`.
7. **Report:** add the deploy log (what ran, outputs, times) and the lessons of the deploy (SKILL.md section 7) to
   `lantabura/upgrades/<tag>.md` and commit it.

## Rollback

What decides is whether new migrations ran, not whether the Plane version changed:

- **No new migrations** (always so between two releases of one Plane version): `swap.sh` with `FROM` and `TO` exchanged, then
  restart (RUNBOOK "Rollback"). It sets `APP_RELEASE` back too. No restore, no data lost.
- **New migrations ran, also partly:** the same swap, **and** restore the dump of step 2 into the database before the old
  version starts. It loses everything written since the dump: say so before doing it. There is no script for the restore
  and it has not been rehearsed: write the exact commands and test them on the local stack before you ask for the
  deploy.

Each step needs permission like any other server step.
