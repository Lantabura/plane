#!/usr/bin/env bash
# lantabura: step 1 of a release on the server. Backs up, records the state before the swap, pulls the new images.
# Changes nothing in Coolify and restarts nothing.   FROM=v1.5.1-lb.3 TO=v1.5.1-lb.4 bash pre.sh
set -euo pipefail
. "$(dirname "$0")/common.sh"
need_tags

test -d "$B" && touch "$B/.w" && rm "$B/.w"        # the NAS disk is mounted and writable
STAMP=$(date +%Y%m%d-%H%M%S)
echo "$STAMP" > "$W/stamp"

# Database dump (custom format). Holds user data: mode 600.
DUMP="$B/plane-$STAMP-pre-$TO.dump"
(umask 077; docker exec plane-db-$P sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U "$POSTGRES_USER" -d plane -Fc' > "$DUMP")
ls -lh "$DUMP"
N=$(docker exec -i plane-db-$P pg_restore --list < "$DUMP" | grep -c 'TABLE DATA' || true)
echo "table-data=$N"
[ "$N" -gt 0 ] || { echo "STOP: the dump has no table data" >&2; exit 1; }

mounts > "$B/mounts-before-$STAMP.txt"
echo "containers=$(wc -l < "$B/mounts-before-$STAMP.txt")"
cp "$G" "$B/generated-compose-before-$STAMP.yml"
docker ps --format '{{.Names}} {{.Image}}' | grep -- "-$P " | sort > "$B/images-before-$STAMP.txt"
grep -c ":$FROM\$" "$B/images-before-$STAMP.txt" | grep -qx 3 || { echo "STOP: the running images are not $FROM:" >&2; cat "$B/images-before-$STAMP.txt" >&2; exit 1; }
echo "$STAMP" > "$B/LAST"
chown lantabura-staging: "$B"/*"$STAMP"* "$B/LAST"

for i in web proxy realtime; do docker pull -q "ghcr.io/lantabura/plane-$i:$TO"; done
# A newer Plane also brings new official images. Pull them now, not during the downtime.
if [ "${FROM%-lb.*}" != "${TO%-lb.*}" ]; then
  for i in backend space admin live; do docker pull -q "makeplane/plane-$i:${TO%-lb.*}"; done
fi

echo "--- dumps on the NAS (policy: keep the last 3 release dumps; deleting needs the user's OK):"
ls -1t "$B"/plane-*.dump
echo "PRE-OK $STAMP"
