#!/usr/bin/env bash
# lantabura: step 3, the "Restart" button of the Plane service (not "Pull latest images"). Downtime starts here.
set -euo pipefail
. "$(dirname "$0")/common.sh"
grep -v "^//" "$W/restart.php" | docker exec -i coolify php artisan tinker 2>&1 | tail -2
