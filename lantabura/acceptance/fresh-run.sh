#!/usr/bin/env bash
# lantabura: the release acceptance (RUNBOOK A.4) on fresh local stacks, one per browser, run in parallel.
#
#   lantabura/acceptance/fresh-run.sh [chromium|firefox|both]      (default: both)
#
# Each browser gets its own stack (project `plane-accept-<browser>`, an empty database, the seed, `--profile
# extras`), so the two runs share no data and take about as long as one. Images as for lantabura/local:
# WEB_IMAGE, PROXY_IMAGE, REALTIME_IMAGE (set them to the release tags). Ports: CHROMIUM_PORT (8091) and
# FIREFOX_PORT (8092). The stacks are removed at the end; KEEP=1 leaves them running to look at a failure.
# Logs: lantabura/acceptance/out/<browser>-<script>.log, screenshots in out/<browser>/. Exits 1 when a check
# failed, 2 when a stack did not come up.
set -uo pipefail
root="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
cd "$root"

which="${1:-both}"
case "$which" in
  chromium | firefox) browsers=("$which") ;;
  both) browsers=(chromium firefox) ;;
  *) echo "usage: $0 [chromium|firefox|both]" >&2; exit 2 ;;
esac

port_of() { if [[ "$1" == chromium ]]; then echo "${CHROMIUM_PORT:-8091}"; else echo "${FIREFOX_PORT:-8092}"; fi; }
dc() {
  local b="$1"; shift
  LB_PORT="$(port_of "$b")" LB_URL="http://localhost:$(port_of "$b")" \
    docker compose -p "plane-accept-$b" -f lantabura/local/docker-compose.yml --profile extras "$@"
}
out=lantabura/acceptance/out
mkdir -p "$out"

# A fresh stack: `up -d` returns once the API is healthy and the seed started; the seed's exit ends the wait (no
# log matching, no fixed timeout).
fresh() {
  local b="$1" port seed code
  port="$(port_of "$b")"
  dc "$b" down -v --remove-orphans >/dev/null 2>&1
  dc "$b" up -d >"$out/fresh-$b-up.log" 2>&1 || { echo "$b: stack did not start (see $out/fresh-$b-up.log)"; return 2; }
  seed="$(dc "$b" ps -aq seed)"
  code="$(docker wait "$seed")"
  [[ "$code" == 0 ]] || { echo "$b: seed exited with $code"; dc "$b" logs seed | tail -5; return 2; }
  for _ in $(seq 1 60); do
    curl -fsS -m 5 -o /dev/null "http://localhost:$port/realtime/health" && { echo "$b: stack ready on :$port"; return 0; }
    sleep 2
  done
  echo "$b: realtime does not answer on :$port"
  return 2
}

cleanup() { [[ "${KEEP:-0}" == 1 ]] || for b in "${browsers[@]}"; do dc "$b" down -v --remove-orphans >/dev/null 2>&1; done; }
trap cleanup EXIT

start=$(date +%s)
declare -A pid
for b in "${browsers[@]}"; do fresh "$b" & pid[$b]=$!; done
for b in "${browsers[@]}"; do wait "${pid[$b]}" || exit 2; done
echo "stacks ready after $(($(date +%s) - start)) s"

# npm ci once, before the parallel runs
[[ -d lantabura/acceptance/node_modules/playwright-core ]] || (cd lantabura/acceptance && npm ci --no-audit --no-fund)
for b in "${browsers[@]}"; do
  BASE_URL="http://localhost:$(port_of "$b")" OUT="$root/$out/$b" lantabura/acceptance/run.sh "$b" >"$out/fresh-$b.log" 2>&1 &
  pid[$b]=$!
done
failed=0
for b in "${browsers[@]}"; do
  wait "${pid[$b]}" || failed=1
  echo "=== $b"
  grep -E '^(FAIL|FAILED|ACCEPTANCE)' "$out/fresh-$b.log"
  echo "$(grep -c '^PASS' "$out/fresh-$b.log") PASS"
done
echo "total $(($(date +%s) - start)) s"
exit "$failed"
