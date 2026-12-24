# Release runbook: Plane fork `<plane tag>-lb.<N>`

How a new fork release (`lb.<N>`) goes from the laptop to the staging server, the way `lb.2` and `lb.3` were
shipped. Treat the server as production. A release replaces only the three `ghcr.io/lantabura` images
(`plane-web`, `plane-proxy`, `plane-realtime`) of the existing Coolify service (`rq9vi9ymq7vqo6yl7iq2qv2g`,
service id 6), so every volume stays. The backend, workers, `space`, `admin` and `live` keep the official
`makeplane/*:${APP_RELEASE}` images (`APP_RELEASE` in the Coolify environment of the service, `v1.5.3` since `lb.9`).

An **upgrade to a newer Plane** also changes `APP_RELEASE` (`swap.sh` does it when `FROM` and `TO` name different
Plane versions, `pre.sh` pulls the official images) and may run database migrations: follow
[`.agents/skills/lantabura-plane-upgrade/deploy.md`](../../.agents/skills/lantabura-plane-upgrade/deploy.md) on
top of this file. The first deploy of the fork (`lb.1`: new `realtime` service, grants, password variable,
Caddyfile binds removed) and the pending cleanup of the old resources are in
[`first-deploy-lb1.md`](first-deploy-lb1.md).

| File                  | What it is                                                                              |
| --------------------- | --------------------------------------------------------------------------------------- |
| `compose.yml`         | The compose of the service as it should be live: its three image tags name the release. |
| `release/`            | The server scripts of a release: `pre.sh`, `swap.sh`, `restart.sh`, `post.sh`.          |
| `compose.current.yml` | The compose before the fork (official images, 2026-12-11). History; see `first-deploy`. |
| `compose.diff`        | Official → fork compose.                                                                |

**Permissions.** Everything under "Laptop" is free. Every push, and every step on the server, needs the user's
explicit OK, asked per step. An earlier "go ahead" does not cover the next step.

Below, `N` is the new release and `M` the one running now (`N-1` unless a release was skipped). A fix of a
release that was pushed but never deployed gets `<N>.<M>` (`lb.4.1`), because a pushed tag never changes:

```bash
N=4; M=3
TO=v1.5.3-lb.$N; FROM=v1.5.3-lb.$M      # each with its own Plane version: lb.9 is TO=v1.5.3-lb.9 FROM=v1.5.1-lb.8
```

## A. Laptop

1. **Done and green.** On the release branch (`lantabura/v1.5.3-realtime`, or a branch cut from it), the work is
   merged and these pass: `bun test` in `apps/realtime`, `pnpm --filter=web test`, the five checks in
   `lantabura/checks` (plus `bun test lantabura/checks`), `pnpm check`, `pnpm --filter=@plane/i18n sync:check`.
2. **Release note, then the compose.** Both are committed before the images are built, patches included.

   Draft the note in `apps/web/lantabura/release-notes/notes.ts`, as the first entry (`version: "lb.<N>"`): plain
   Indonesian for people who are not technical, what a user can do now, no component names, file names or commit
   language. Show the text to the owner, **get their OK on the wording**, set the date to the day of the deploy, and
   commit it. `build-images.sh` refuses a release whose note is missing or not the first. If the deploy moves to
   another day before the push, correct the date and build again.

   Name the release in the compose, so the image, the compose and the git tag name one commit:

   ```bash
   sed -i "s/:$FROM'/:$TO'/" lantabura/deploy/compose.yml
   grep -c ":$TO'" lantabura/deploy/compose.yml          # 3
   git commit -am "chore(lantabura): compose uses the $TO images"
   ```

3. **Build locally, no push:** `lantabura/scripts/build-images.sh $N`. The labels carry the commit
   (`org.opencontainers.image.revision`).
4. **Test those images on the local stack** ([`lantabura/local/README.md`](../local/README.md)), with
   `WEB_IMAGE`, `PROXY_IMAGE` and `REALTIME_IMAGE` set to the `$TO` tags, then the acceptance scripts in both
   browsers, each on its own fresh stack and in parallel: `lantabura/acceptance/fresh-run.sh` with those three
   variables set (it starts the stacks, waits for the seed, runs `run.sh` per browser and removes the stacks; see
   its README). Then the manual rows of `lantabura/acceptance/CRITERIA.md` that the release touches. A `FAIL` that a
   single repeat does not clear stops the release.
5. **Schema check.** If `apps/realtime/sql/grants.sql` changed since the last release
   (`git diff $FROM -- apps/realtime/sql/grants.sql`), the server needs step C.2.

## B. Push (ask first)

1. The branch: `git push origin lantabura/v1.5.3-realtime`. CI (`Lantabura tests`) must be green.
2. The images: `lantabura/scripts/build-images.sh $N --push`. It needs a clean tree, builds the same commit again
   (from the cache) and refuses a tag that already exists on GHCR, so a pushed tag never changes.
3. The git tag, on the commit of A.2 (the one the images were built from):

   ```bash
   git tag -a $TO -m "$TO: source of the ghcr.io/lantabura/plane-{web,proxy,realtime}:$TO images"
   git push origin refs/tags/$TO
   ```

4. The packages are public (the server is not logged in to GHCR). Anonymous check, from any machine:

   ```bash
   for p in web proxy realtime; do
     t=$(curl -s "https://ghcr.io/token?scope=repository:lantabura/plane-$p:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
     curl -s -H "Authorization: Bearer $t" https://ghcr.io/v2/lantabura/plane-$p/tags/list; echo
   done                                                  # each list contains $TO
   ```

## C. Server (ask before each step)

Run as **root** on the server: the Coolify web terminal (Terminal → `localhost`), or
`ssh lantabura-staging@192.168.1.200` then `sudo -i`. The scripts need root because they read
`/data/coolify` and run `tinker` in the `coolify` container. Keep one shell for the whole release.

**C.0 Get the scripts** of the release tag (the repository is public):

```bash
N=4; M=3; export TO=v1.5.3-lb.$N FROM=v1.5.3-lb.$M W=/root/lantabura-release
mkdir -p $W && cd $W
for f in common.sh pre.sh swap.sh swap.php restart.sh restart.php post.sh; do
  curl -fsSLO https://raw.githubusercontent.com/Lantabura/plane/$TO/lantabura/deploy/release/$f
done
```

**C.1 Back up and pull** (no downtime): `bash pre.sh`. It dumps the database to `/mnt/data/plane/backups`
(`plane-<stamp>-pre-$TO.dump`, mode 600, checked with `pg_restore --list`), saves the mounts, the generated
compose and the running images, stops if the running images are not `$FROM`, and pulls the three `$TO` images.
It ends with `PRE-OK <stamp>` and lists the dumps. **Stop** if it does not print `PRE-OK`.

The policy keeps the last 3 release dumps (see "Backups" below). Deleting the older ones is its own step: show the
list to the user and delete only what they confirm (`ls -1t /mnt/data/plane/backups/plane-*.dump | tail -n +4`
are the candidates).

**C.2 Grants** (only when A.5 found a change). From the laptop, before the swap:

```bash
for f in grants verify; do
  ssh lantabura-staging@192.168.1.200 \
    'docker exec -i plane-db-rq9vi9ymq7vqo6yl7iq2qv2g sh -c "PGPASSWORD=\"\$POSTGRES_PASSWORD\" psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d plane"' \
    < apps/realtime/sql/$f.sql
done
```

Idempotent and read-only, column level. `verify.sql` must show `SELECT` only, on the columns of `grants.sql`.
A column the live schema lacks fails the whole file (one transaction); then stop.

**C.3 Swap the tags** (no restart yet): `bash swap.sh`. It does what saving the compose in the Coolify UI does,
but only replaces the three `ghcr.io/lantabura/...:$FROM` tags with `$TO`, and aborts unless it finds exactly
three of `$FROM` and none of `$TO`. Expected output: `SWAP-OK dirty=yes $TO=3 APP_RELEASE=<plane tag>`, a diff of **only
the three image lines** (an upgrade can add lines: the skill's `deploy.md`, step 4), the minio bind
`/mnt/data/plane/uploads:/export`, and every volume name starting with `rq9vi9ymq7vqo6yl7iq2qv2g_`. Any other volume name means an empty database after the restart: **do not restart**;
run the swap back (`FROM=$TO TO=$FROM bash swap.sh`) and report.

A Coolify update since the last release makes the generated compose differ in more than the three image lines,
because Coolify writes the file anew in its current format. `lb.4.1` (Coolify 4.7.10 → 4.7.11): 14 labels
`coolify.version` and 14 new `stop_grace_period: 30s`, one per service. `lb.6` (4.7.11 → 4.7.13): only the 14
`coolify.version` labels. That is Coolify's own format, not a change
of the service: check that nothing else (environment, ports, volumes, binds) differs, report it, then restart.

(The UI way gives the same result: Plane service → **Edit Compose File** → change the three tags → **Save**. The
script is preferred because it checks the counts and never touches anything else.)

**C.4 Restart:** `bash restart.sh` (the **Restart** button, not "Pull latest images"). Downtime starts: about
2 minutes until the API answers (115 to 120 s for `lb.7.1`, `lb.8` and `lb.9`); its container reports healthy
earlier. From the laptop you can watch it come back:

```bash
until curl -sf -m 5 https://<plane-domain>/realtime/health | grep -q '"ok":true'; do sleep 5; done
```

**C.5 Verify:** `bash post.sh`. It waits until every container is healthy, then prints: the containers and
images (`images on $TO: 3`), the mounts diff against C.1, realtime health, and error lines per service.

- Mounts: expected no difference, except the anonymous volume of `plane-minio` on `/data`, which Docker creates
  anew with the container. Plane does not use it (minio serves `/export`, the bind on the NAS); `lb.3` showed
  both old and new at 4 KB. Any other difference: stop and report.
- Errors: a few `connection refused` / `502` lines from `proxy` in the first seconds, while `api` starts, are
  normal. Anything later is not.

Then, from the laptop:

```bash
PLANE_URL=https://<plane-domain>
curl -s -o /dev/null -w '%{http_code}\n' $PLANE_URL/                    # 200
curl -s -o /dev/null -w '%{http_code}\n' $PLANE_URL/api/instances/      # 200
curl -s -o /dev/null -w '%{http_code}\n' $PLANE_URL/realtime/events     # 204 (not logged in)
```

And in a browser, logged in with two accounts: the acceptance rows the release touches (board, peek, the new
features), an attachment opens, DevTools → Network → `events` stays open and gets a `: ping` every 20 s. Tabs that
were open before the restart run the old frontend until reloaded.

**C.6 Record:** tell the user the dump file, the downtime, and the results. Update `lantabura/STATUS.md` ("Live
on staging", "Releases", "Next") and commit it; pushing that commit is one more push to ask for.

## Backups

Two kinds of dumps, both on the NAS disk `/mnt/data` (`/dev/sda1`), never only on the system disk:

| Kind    | Made by                                   | Where (`/mnt/data/plane/backups/`) | Kept                    |
| ------- | ----------------------------------------- | ---------------------------------- | ----------------------- |
| Release | `pre.sh`, before every deploy             | `plane-<stamp>-pre-<tag>.dump`     | last 3, deleted by hand |
| Daily   | Coolify backup schedule, 00:00 WIB        | `coolify/plane-db/pg-dump-*.dmp`   | 7, pruned by Coolify    |
| Weekly  | Coolify backup schedule, Sunday 01:00 WIB | `coolify/plane-db/pg-dump-*.dmp`   | 4, pruned by Coolify    |

The schedules are in Coolify → Projects → the Plane project → resource `plane` → `plane-db` → **Backups** (with
**Backup Now** and each run's log). Coolify writes to
`/data/coolify/backups/databases/root-team-0/plane-rq9vi9ymq7vqo6yl7iq2qv2g-plane-db-rq9vi9ymq7vqo6yl7iq2qv2g`,
which is a symlink to `coolify/plane-db` above. Each schedule prunes only its own runs. Uploads
(`/mnt/data/plane/uploads`) have no backup yet (`STATUS.md`).

## Rollback

Going back needs a database restore **only when the newer release brought new migrations**. Between two releases of one
Plane version that is never so: the fork changes no schema, and extra grants are harmless. Across Plane versions the
upgrade report says it (`v1.5.3` had none). Without new migrations, for both cases:

```bash
NEW=$TO OLD=$FROM                      # of the release to undo, for example v1.5.3-lb.9 and v1.5.1-lb.8
FROM=$NEW TO=$OLD bash swap.sh         # same checks as C.3; sets APP_RELEASE back too
bash restart.sh
FROM=$NEW TO=$OLD bash post.sh
```

Tags on GHCR are never overwritten, so this runs exactly the old build. When new migrations ran, the dump of C.1 must be
restored as well: see "Rollback" in the upgrade skill's
[`deploy.md`](../../.agents/skills/lantabura-plane-upgrade/deploy.md). A restore, also one for damaged data, discards
everything written since the dump.

## Where release files go

Every dump and every other file of a release goes to **`/mnt/data/plane/backups`**, on the separate 3.6 TB disk
(`/dev/sda1`, the "NAS"), never on the system disk. The directory belongs to `lantabura-staging` (mode 700);
`pre.sh` runs as root and gives its files back to `lantabura-staging`. `~lantabura-staging/plane-backups` is a
symlink to it; commands and notes name the real path. The uploads (minio) live on the same disk, in
`/mnt/data/plane/uploads`; they have no scheduled backup.
