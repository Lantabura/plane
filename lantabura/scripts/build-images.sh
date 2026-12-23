#!/usr/bin/env bash
# lantabura: build (and optionally push) the three Lantabura images for linux/amd64.
#
#   lantabura/scripts/build-images.sh <N>          # build v1.5.1-lb.<N> locally
#   lantabura/scripts/build-images.sh <N> --push   # build, then push to GHCR
#
# IMAGES="web proxy realtime" (default) limits what is built, for local testing.
# --push always needs all three and a clean git tree. It never pushes `latest` and
# never overwrites a tag that already exists in the registry, so a rollback to an
# older lb.<N> always gets the same image.
#
# The note for lb.<N> must be the first one in apps/web/lantabura/release-notes/notes.ts, because the app shows
# that version and that text.
set -euo pipefail

PLANE_VERSION="v1.5.1"
REGISTRY="ghcr.io/lantabura"
PLATFORM="linux/amd64"
ALL_IMAGES="web proxy realtime"
IMAGES="${IMAGES:-$ALL_IMAGES}"

usage() {
  echo "usage: $0 <N> [--push]" >&2
  exit 2
}

[[ $# -ge 1 && $# -le 2 ]] || usage
N="$1"
# a fix release of an unreleased lb.<N> is lb.<N>.<M> (lb.4.1)
[[ "$N" =~ ^[1-9][0-9]*(\.[1-9][0-9]*)?$ ]] || usage
PUSH=0
if [[ $# -eq 2 ]]; then
  [[ "$2" == "--push" ]] || usage
  PUSH=1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
TAG="${PLANE_VERSION}-lb.${N}"
REVISION="$(git rev-parse HEAD)"
DIRTY=""
[[ -z "$(git status --porcelain)" ]] || DIRTY=1

# grep, not bun: a build machine may lack bun. `|| true` keeps "no match" from ending the script without a message.
NOTES="apps/web/lantabura/release-notes/notes.ts"
[[ -f "$NOTES" ]] || {
  echo "$NOTES is missing: lb.${N} needs a release note." >&2
  exit 1
}
NOTE_VERSIONS="$(grep -oE '^[[:space:]]*version: "[^"]+"' "$NOTES" | cut -d'"' -f2 || true)"
if ! grep -qxF "lb.${N}" <<<"$NOTE_VERSIONS"; then
  echo "No release note for lb.${N} in $NOTES. Write it, get the owner's OK on the wording, then build." >&2
  exit 1
fi
if [[ "${NOTE_VERSIONS%%$'\n'*}" != "lb.${N}" ]]; then
  echo "The first release note in $NOTES is ${NOTE_VERSIONS%%$'\n'*}, not lb.${N}. The newest release comes first." >&2
  exit 1
fi

image_ref() { echo "${REGISTRY}/plane-$1:${TAG}"; }

for name in $IMAGES; do
  case "$name" in
    web | proxy) ;;
    realtime)
      [[ -f apps/realtime/Dockerfile ]] || {
        echo "apps/realtime/Dockerfile is missing: merge the realtime service branch first." >&2
        exit 1
      }
      ;;
    *)
      echo "unknown image '$name' (expected: $ALL_IMAGES)" >&2
      exit 2
      ;;
  esac
done

if ((PUSH)); then
  [[ "$IMAGES" == "$ALL_IMAGES" ]] || {
    echo "--push releases all three images together; unset IMAGES." >&2
    exit 1
  }
  [[ -z "$DIRTY" ]] || {
    echo "--push needs a clean git tree, so the image matches commit ${REVISION}." >&2
    exit 1
  }
  for name in $IMAGES; do
    if docker manifest inspect "$(image_ref "$name")" >/dev/null 2>&1; then
      echo "$(image_ref "$name") already exists. Use a new <N>." >&2
      exit 1
    fi
  done
fi

build() {
  local name="$1" dockerfile="$2" context="$3"
  shift 3
  echo "==> $(image_ref "$name")"
  docker buildx build \
    --platform "$PLATFORM" \
    --load \
    --file "$dockerfile" \
    --tag "$(image_ref "$name")" \
    --label "org.opencontainers.image.source=https://github.com/Lantabura/plane" \
    --label "org.opencontainers.image.revision=${REVISION}${DIRTY:+-dirty}" \
    --label "org.opencontainers.image.version=${TAG}" \
    "$@" \
    "$context"
}

for name in $IMAGES; do
  case "$name" in
    web) build web apps/web/Dockerfile.web . ;;
    proxy) build proxy lantabura/docker/proxy.Dockerfile apps/proxy --build-arg "PLANE_VERSION=${PLANE_VERSION}" ;;
    realtime) build realtime apps/realtime/Dockerfile apps/realtime ;;
  esac
done

# Push only after every build succeeded, so a failed build never leaves a partial release.
if ((PUSH)); then
  for name in $IMAGES; do
    docker push "$(image_ref "$name")"
  done
fi

echo "Done:"
for name in $IMAGES; do echo "  $(image_ref "$name")"; done
