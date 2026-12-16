#!/usr/bin/env bash
# lantabura: step 4, after the restart. Waits until every container is healthy, then compares with the state
# saved by pre.sh.   TO=v1.5.1-lb.4 bash post.sh
set -uo pipefail
. "$(dirname "$0")/common.sh"
STAMP=$(cat "$W/stamp")
# Coolify stops every container before it starts them again, so "all running ones are healthy" is true early
# (lb.4.1: two were left). Wait for as many containers as before, all healthy, and for the API itself: its
# healthcheck passes about a minute before gunicorn answers.
EXPECTED=$(wc -l < "$B/mounts-before-$STAMP.txt")
for _ in $(seq 1 100); do
  RUNNING=$(docker ps --filter "name=$P" --format '{{.Status}}' | wc -l)
  [ "$RUNNING" -ge "$EXPECTED" ] && [ "$(docker ps --filter "name=$P" --format '{{.Status}}' | grep -vc healthy)" = 0 ] && break
  sleep 3
done
for _ in $(seq 1 60); do
  docker exec proxy-$P wget -qO /dev/null http://api:8000/api/instances/ 2>/dev/null && { echo "API-OK"; break; }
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
