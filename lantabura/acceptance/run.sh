#!/usr/bin/env bash
# Run the acceptance scripts of the fork against the local stack, in one or both browsers.
#
#   lantabura/acceptance/run.sh [chromium|firefox|both]     (default: both)
#
# Environment: see lib.mjs (BASE_URL, CHROMIUM_PATH, WORKSPACE, ...). Prints one PASS/FAIL line per check
# and a summary; exits 1 when anything failed, 2 when the stack or a browser is missing (browsers.mjs). Needs Node >= 18 and `npm ci` (done here when missing).
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

which="${1:-both}"
case "$which" in
  chromium | firefox) browsers=("$which") ;;
  both) browsers=(chromium firefox) ;;
  *) echo "usage: $0 [chromium|firefox|both]" >&2; exit 2 ;;
esac

[[ -d node_modules/playwright-core ]] || npm ci --no-audit --no-fund
node browsers.mjs "$which" || exit 2
export BASE_URL="${BASE_URL:-http://localhost:8080}"
curl -fsS -m 5 -o /dev/null "$BASE_URL/realtime/health" || { echo "the local stack does not answer at $BASE_URL (lantabura/local/README.md)" >&2; exit 2; }

mkdir -p out
failed=0
for b in "${browsers[@]}"; do
  for script in rid smoke r2 r3 r5 r6-drop r6-preview r7-comment r8-quick-actions r9-branding; do
    echo "=== $b: $script.mjs"
    BROWSER="$b" node "$script.mjs" >"out/$b-$script.log" 2>&1
    code=$?
    grep -E '^(PASS|FAIL)' "out/$b-$script.log"
    if [[ $code -ne 0 ]]; then
      failed=1
      echo "FAILED: $b $script.mjs exited with $code (full log: lantabura/acceptance/out/$b-$script.log)"
      grep -vE '^(PASS|FAIL|\[\{)' "out/$b-$script.log" | tail -5
    fi
  done
done
if [[ "$failed" == 0 ]]; then echo "ACCEPTANCE OK (${browsers[*]})"; else echo "ACCEPTANCE FAILED (${browsers[*]}): see FAIL lines above" >&2; fi
exit "$failed"
