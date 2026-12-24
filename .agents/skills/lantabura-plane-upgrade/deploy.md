# Deploy

**Only after the user's explicit permission, and every server step needs its own.** The server is production.
The procedure is [`lantabura/deploy/RUNBOOK.md`](../../../lantabura/deploy/RUNBOOK.md) (laptop A, push B, server
C, with the scripts in `lantabura/deploy/release/`); this file lists what an **upgrade** changes compared with the
routine `lb.<N>` release the RUNBOOK describes. Release candidates and
pre-releases are never deployed.

## Before you ask for permission

Tell the user, plainly:

- A new upstream version **runs database migrations** when its `migrator` starts. Putting the old image tags
  back does **not** undo them. **Rolling back across versions means restoring the dump taken before the deploy**
  (everything written since is lost). The RUNBOOK's sentence "needs no database restore" is true only between two
  fork releases of the _same_ Plane version (`lb.N` to `lb.N-1`).
- Downtime: Coolify recreates every container of the service, a few minutes, plus the migration time.
- What is deployed: the tag, the report (`lantabura/upgrades/<tag>.md`), the migrations (list them), what the
  tests and acceptance showed, what was not done (manual checks), the open questions.
- Which steps need which permission: pushing the branch, pushing the three images, then each server step.

Do not ask while a stop is unresolved or while the overlap question (SKILL.md section 6) is open.

## Steps (adapt the RUNBOOK; ask before each group)

1. **Push** (RUNBOOK B): the branch, the images (`lantabura/scripts/build-images.sh <N> --push` needs a clean
   tree and never overwrites a tag), the git tag `<tag>-lb.<N>`, and check the packages are public.
2. **Back up and pull (RUNBOOK C.0, C.1):** `pre.sh` dumps to the NAS disk `/mnt/data/plane/backups` (never the
   system disk), checks the dump with `pg_restore --list`, records mounts, generated compose and images, and pulls
   the new images. Stop if it does not print `PRE-OK`. The `FROM` and `TO` tags carry the old and new Plane
   version (`FROM=v1.5.1-lb.4 TO=v1.5.2-lb.5`).
3. **Grants (RUNBOOK C.2):** apply `apps/realtime/sql/grants.sql` and `verify.sql`. It is idempotent and safe
   before the swap. If the new grants reference a table or column the old schema does not have yet, apply
   them **after** the migrations ran (a missing column fails the whole file, it is in one transaction).
4. **Swap the compose** (`swap.sh` does all of this when `FROM` and `TO` name different Plane versions): the three `ghcr.io/lantabura` image tags (RUNBOOK C.3, `swap.sh`) **and**
   `APP_RELEASE` in the Coolify environment of the Plane service change **together**, to the new tag:
   `web` and `proxy` no longer follow `APP_RELEASE`, while `api`, `worker`, `beat-worker`, `migrator`, `live`,
   `space` and `admin` do; changing only one leaves frontend and backend on different versions. Then restart
   (`restart.sh`, not "Pull latest images"). Check the generated file for the expected images and volumes before
   the restart (`swap.sh` prints it).
5. **Wait for the migrator** to finish (`docker logs` of the migrator container; the stack starts after it).
   A failed migration is a stop: do not retry blindly; report, and the way back is the restore below.
6. **Post-deploy checks (RUNBOOK C.5, `post.sh`):** all containers healthy, `mounts | diff` against the saved list,
   `/realtime/health` ok, `/realtime/events` answers 204 when logged out, one hashed asset has
   `Cache-Control: ... immutable`, boards load, and the acceptance list of SPEC section 5 with two accounts.
   Tabs open before the swap run old frontend code until reloaded.
7. **Report:** add the deploy log (what ran, outputs, times) to `lantabura/upgrades/<tag>.md` and commit it.

## Rollback

- Same Plane version (`<tag>-lb.N` to `-lb.N-1`): `swap.sh` back to the previous tags and restart (RUNBOOK
  "Rollback").
- **Across Plane versions, no new migrations between them:** as above; `swap.sh` also sets `APP_RELEASE` back. Say in
  the report that there were none.
- **Across Plane versions, migrations ran:** restore the dump from step 2 into the database, put the old compose
  (`lantabura/deploy/compose.yml` of the old branch) and the old `APP_RELEASE` back, restart. Restoring needs
  permission like any other server step, and loses data written since the dump: say so before doing it.
