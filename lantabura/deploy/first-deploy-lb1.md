# First deploy of the fork: `v1.5.1-lb.1` (realtime)

**History, done on 2026-12-11.** Later releases follow [`RUNBOOK.md`](RUNBOOK.md). This file stays for what only
the first deploy did (the `realtime` service, grants, `REALTIME_DB_PASSWORD`, the Caddyfile binds removed), for the
rollback to the official images (no longer possible as written since the cleanup), and for the **cleanup** at the
end, done on 2026-12-16.

Treat the server as production. This replaces the images of `web` and `proxy`, adds `realtime`, and
keeps the same Coolify service (`rq9vi9ymq7vqo6yl7iq2qv2g`, service id 6), so every volume stays.

| File                  | What it is                                                                            |
| --------------------- | ------------------------------------------------------------------------------------- |
| `compose.current.yml` | Exact copy of the compose live on 2026-12-11 (it holds no literal secrets). Rollback. |
| `compose.yml`         | The new compose.                                                                      |
| `compose.diff`        | Old → new.                                                                            |

**Downtime:** Coolify recreates every container of the service, so plan for a few minutes.

Unless a step says "laptop", run commands on the server (`ssh lantabura-staging@192.168.1.200`)
after setting (keep one shell session: later steps reuse these and `mounts`):

```bash
P=rq9vi9ymq7vqo6yl7iq2qv2g
B=/mnt/data/plane/backups   # the real path, on the separate disk (see "Backups" below)
PLANE_URL=https://<your Plane domain>
```

## 0. Before the maintenance window

1. **Laptop:** release the images from a clean tree that contains the web, realtime and infra work.

   ```bash
   lantabura/scripts/build-images.sh 1 --push
   ```

   For a later release use the next `<N>` and put it in the three image tags of `compose.yml`.

2. In GitHub (organization → Packages), make `plane-web`, `plane-proxy` and `plane-realtime`
   **public**. New GHCR packages are private, and the server is not logged in to GHCR.

3. Pull the images on the server. This proves they are public and shortens the downtime.

   ```bash
   for i in web proxy realtime; do docker pull ghcr.io/lantabura/plane-$i:v1.5.1-lb.1; done
   ```

4. **Laptop:** check that nobody changed the live compose since the copy. No output means no drift.
   If there is a diff, apply it to `compose.yml` and `compose.current.yml` before going on.

   ```bash
   ssh lantabura-staging@192.168.1.200 'docker exec coolify-db sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -At -c \"select docker_compose_raw from services where id=6\""' \
     | diff - lantabura/deploy/compose.current.yml
   ```

5. In Coolify, `APP_RELEASE` of the Plane service must be `v1.5.1`. The other services still use it.

## Backups

Every dump and every other file of a backup goes to **`/mnt/data/plane/backups`**, on the separate
3.6 TB disk (`/dev/sda1`), never on the system disk. The directory belongs to `lantabura-staging`
(mode 700), so **no `sudo` is needed** to write or delete there. `~lantabura-staging/plane-backups`
is a symlink to it: writing through the symlink works, but commands and notes name the real path.

Since 2026-12-16 there are two kinds of dumps (see `RUNBOOK.md`, "Backups"): the dump before each release
(`plane-*.dump`, keep the **last 3**) and the scheduled Coolify backups in `coolify/plane-db/` (Coolify prunes
them). After a successful new release dump, the older ones are candidates; delete only with the owner's OK:

```bash
ls -1t "$B"/plane-*.dump | tail -n +4
```

When SSH is not reachable (for example the laptop is on another network), the Coolify web terminal
(Terminal → `localhost`) runs as `root` on the server and can run the same commands. Use the real
path there too: `~` is `/root`, not the `lantabura-staging` home. The files it creates belong to
`root`, so run `chown lantabura-staging: "$B"/<file>` on them afterwards.

## 1. Back up

```bash
test -d "$B" && touch "$B/.w" && rm "$B/.w"   # the disk is mounted and writable
STAMP=$(date +%Y%m%d-%H%M%S)

# Database dump (custom format). Holds user data: keep it mode 600.
(umask 077; docker exec plane-db-$P sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U "$POSTGRES_USER" -d plane -Fc' > "$B/plane-$STAMP.dump")
ls -lh "$B/plane-$STAMP.dump"
docker exec -i plane-db-$P pg_restore --list < "$B/plane-$STAMP.dump" | grep -c 'TABLE DATA'   # must be > 0

# What is mounted now, and the two Caddyfiles Coolify bind-mounts today.
mounts() {
  for c in $(docker ps --format '{{.Names}}' | grep -- "-$P\$" | sort); do
    docker inspect "$c" --format '{{.Name}}{{range .Mounts}} {{if .Name}}{{.Name}}{{else}}{{.Source}}{{end}}:{{.Destination}}{{end}}'
  done
}
mounts > "$B/mounts-before-$STAMP.txt"
for s in proxy web; do sudo cp /data/coolify/services/$P/$s/Caddyfile "$B/$s.Caddyfile-$STAMP"; done
```

Stop here if the dump is empty or `pg_restore --list` fails. Then prune old dumps as described in
"Backups". Only the Caddyfile copy reads from the root-owned `/data/coolify`, so it is the
one step that needs `sudo`.

## 2. Database grants

The role `plane_realtime` already exists (the old `plane-realtime` resource uses it). The grants are
read-only, column level, and safe to run again. The old service keeps working.

**Laptop**, from the repository root:

```bash
for f in grants verify; do
  ssh lantabura-staging@192.168.1.200 \
    'docker exec -i plane-db-rq9vi9ymq7vqo6yl7iq2qv2g sh -c "PGPASSWORD=\"\$POSTGRES_PASSWORD\" psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d plane"' \
    < apps/realtime/sql/$f.sql
done
```

Check the `verify.sql` output: `SELECT` only, on the columns listed in `grants.sql`, and no
whole-table privileges or role memberships.

## 3. Password variable

In Coolify, add `REALTIME_DB_PASSWORD` under **Plane service → Environment Variables**.

Use the password the role already has: it is inside `DATABASE_URL` of the `plane-realtime` resource
(`postgresql://plane_realtime:<password>@...`). Copy it exactly as written there. Do not change the
role's password: the old service needs it if you roll back.

The compose uses `${REALTIME_DB_PASSWORD:?}`, so Docker Compose refuses to start the stack while the
value is missing.

## 4. Swap the compose

1. Coolify → Plane service → **Edit Compose File** → replace everything with `compose.yml` → **Save**.
   Saving does not restart anything.
2. Check that a `realtime` entry now appears and that `web` and `proxy` show the `ghcr.io` images.
3. Check the file Coolify generated **before** restarting:

   ```bash
   sudo grep -nE 'image: .*lantabura|Caddyfile|:/export|_(pgdata|redisdata|rabbitmq-data|proxy-config|proxy-data|logs-)' \
     /data/coolify/services/$P/docker-compose.yml
   ```

   Expected: three `ghcr.io/lantabura` images, **no** `Caddyfile` line,
   `/mnt/data/plane/uploads:/export`, and volume names starting with `rq9vi9ymq7vqo6yl7iq2qv2g_`.
   Any other volume name means an empty database after restart: restore `compose.current.yml` instead.

4. Press **Restart** (not "Pull latest images").

> **Coolify file volumes.** Saving a compose does not reliably write the content of a file volume to
> the host. Whenever a compose adds or changes one, write it before restarting:
>
> ```bash
> docker exec coolify php artisan tinker --execute='App\Models\LocalFileVolume::whereIn("id", [5, 6])->get()->each->saveStorageOnServer();'
> ```
>
> This swap only removes file volumes, so it is not needed here. It **is** needed on rollback.

## 5. Verify

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}' | grep $P   # all healthy
mounts | diff "$B/mounts-before-$STAMP.txt" -
docker exec realtime-$P wget -qO- http://127.0.0.1:3000/health; echo           # "ok":true
docker logs --tail 50 realtime-$P

curl -s -o /dev/null -w '%{http_code}\n' $PLANE_URL/realtime/events      # 204 (not logged in)
curl -s -o /dev/null -w '%{http_code}\n' $PLANE_URL/realtime/client.js   # 404
curl -s $PLANE_URL/ | grep -c realtime/client.js                         # 0
A=$(docker exec web-$P sh -c 'ls /usr/share/caddy/html/assets | grep "\.js$" | head -1')
curl -sI $PLANE_URL/assets/$A | grep -i cache-control                    # max-age=31536000, immutable
```

The expected mount differences are only the two removed Caddyfile binds and the new `realtime`
line. `plane-minio` may show a different anonymous volume on `/data`; Plane does not use it.

Then in browsers:

- Log in, open an existing attachment and upload a new one (minio bind).
- Run the acceptance list in `lantabura/SPEC.md` section 5 with two accounts.
- DevTools → Network → `events` stays open and receives a `: ping` every 20 s (through Cloudflare).
- `docker logs --tail 20 web-$P` shows visitors' public IPs, not a Docker address.

Tabs that were open before the swap still run the old `client.js`. It ignores the new event names,
so they neither reload nor update until the user reloads once.

## Rollback

Needs no database restore: R1 changes no schema, and the extra grants are harmless to leave.

**Before the cleanup below** (back to the official images). **No longer possible as written:** the cleanup ran
on 2026-12-16, so service 7 and the Caddyfile storages are gone. Rebuilding them needs the Caddyfiles from
`lantabura/reference/*.live` or `$B/*.Caddyfile-20261211-120344`.

1. Make sure the `plane-realtime` resource (service 7) is running.
2. Coolify → Plane service → **Edit Compose File** → paste `compose.current.yml` → **Save**.
3. Write the Caddyfiles back to the host and check them:

   ```bash
   docker exec coolify php artisan tinker --execute='App\Models\LocalFileVolume::whereIn("id", [5, 6])->get()->each->saveStorageOnServer();'
   sudo sha256sum /data/coolify/services/$P/{proxy,web}/Caddyfile
   # 66ae19155fc7f47c03c731a05ce0e1314389fbe2be7adf2eb1f2d380f5dba9e4  proxy
   # 9cbcf761d4a2ad7a8c1b7f4a6ca13045e729fc430b0958594b0e211b6ce8d6d0  web
   ```

4. **Restart**, then check that boards load and `docker ps` is healthy.

**A later release** (`lb.<N>` → `lb.<N-1>`): set the previous tag on the three `ghcr.io` images and
restart. Tags are never overwritten, so this gives exactly the old build.

Restoring the dump is only for damaged data, not part of a rollback. It discards everything written
since the dump.

## Cleanup (done on 2026-12-16)

Done after `lb.3` had run for four days with healthy containers, a quiet realtime log and `maxPollMs` 409. What
actually happened is under "Cleanup log" below.

After this, the "official images" rollback above no longer works as written, because Coolify has lost
the Caddyfile contents. They remain in `lantabura/reference/*.live` and in `$B`.

1. Coolify → resource `plane-realtime` (service id 7) → **Delete**. Its compose only joins the Plane
   network as `external`, so deleting it does not remove that network or any Plane volume.
2. Confirm its file volumes (7 and 8) are gone, and that 5 and 6 are the two Caddyfiles:

   ```bash
   docker exec coolify-db sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -c "select id, fs_path, mount_path from local_file_volumes where id between 4 and 8"'
   ```

3. Delete the two Caddyfile storages. Delete any of 7 and 8 that is still listed the same way.
   **Never delete id 4**: it is the minio uploads directory.

   ```bash
   docker exec coolify php artisan tinker --execute='App\Models\LocalFileVolume::whereIn("id", [5, 6])->where("mount_path", "/etc/caddy/Caddyfile")->get()->each->delete();'
   ```

4. Check Plane once more. Keep the dump from step 1 until you are sure.

### Cleanup log (2026-12-16)

- Service 7 deleted by the owner in the Coolify UI ("delete connected networks" unchecked). Its container,
  `/data/coolify/services/xorr1z8ywjjwu7rvahmmnwyg` and volumes 7 and 8 went with it; network `rq9vi9…` stayed.
- Volumes 5 and 6: the tinker `delete()` removes only the database row, **not the file**. Both Caddyfiles were
  byte-identical to `$B/{proxy,web}.Caddyfile-20261211-120344` and were removed by hand. Only id 4 is left.
- Docker volumes: five empty anonymous volumes no container used (old minio `/data` volumes, one per recreate)
  and `rq9vi9ymq7vqo6yl7iq2qv2g_uploads` (244 KB of `.minio.sys` from the official-image days, unused) were
  removed; the latter was archived first as `$B/volume-rq9vi9-uploads-minio-sys-20261216.tar.gz`. The anonymous
  volume the running minio uses stays.
- Old dumps from before the migration test deleted; the three release dumps (`lb.1`, `lb.2`, `lb.3`) stay.
- Root-owned paths were reached with `docker run --rm -v <path>:<path> postgres:15.7-alpine` (an image already on
  the server), since `sudo` needs a password over SSH.
