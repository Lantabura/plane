#!/usr/bin/env bash
# lantabura: step 2. Swaps the three image tags in Coolify (no restart) and shows what changed in the generated
# compose. Expected: only the three image lines; with a newer Plane also APP_RELEASE and the official images.   FROM=v1.5.1-lb.3 TO=v1.5.1-lb.4 bash swap.sh
set -euo pipefail
. "$(dirname "$0")/common.sh"
need_tags
STAMP=$(cat "$W/stamp")
grep -v "^//" "$W/swap.php" | docker exec -i -e FROM="$FROM" -e TO="$TO" coolify php artisan tinker 2>&1 | tail -3
echo "--- generated compose diff (before -> after; expected: the three image lines only, plus APP_RELEASE, the official images and NUM_PROXIES when Plane changes):"
diff "$B/generated-compose-before-$STAMP.yml" "$G" || true
echo "--- checks (three ghcr.io/lantabura images, the minio bind, volume names starting with ${P}_):"
grep -nE 'image: .*lantabura|:/export' "$G"
grep -oE '(rq9vi9ymq7vqo6yl7iq2qv2g_[a-z0-9_-]+|[a-z0-9]{20,}_[a-z0-9_-]+):' "$G" | sort -u
