#!/usr/bin/env bash
# lantabura: step 4, after the restart. Waits until every container is healthy, then compares with the state
# saved by pre.sh.   TO=v1.5.1-lb.4 bash post.sh
set -uo pipefail
. "$(dirname "$0")/common.sh"
STAMP=$(cat "$W/stamp")
for _ in $(seq 1 100); do
  [ "$(docker ps --filter "name=$P" --format '{{.Status}}' | grep -vc healthy)" = 0 ] && break
  sleep 3
done
docker ps --format '{{.Names}} {{.Image}} {{.Status}}' | grep -- "-$P " | sort
[ -z "${TO:-}" ] || echo "images on $TO: $(docker ps --format '{{.Image}}' | grep -c "lantabura/plane-.*:$TO\$") (expected 3)"
echo "--- mounts diff (expected: nothing, or only the anonymous volume of plane-minio on /data):"
mounts | diff "$B/mounts-before-$STAMP.txt" - && echo MOUNTS-SAME
echo "--- realtime health:"; docker exec realtime-$P wget -qO- http://127.0.0.1:3000/health; echo
echo "--- error lines in the last 10 minutes:"
for c in realtime web proxy api worker beat-worker; do
  echo "[$c] $(docker logs --since 10m "$c-$P" 2>&1 | grep -ciE 'error|exception|traceback|fatal')"
done
