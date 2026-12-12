# Lantabura fork of Plane

Plane `v1.5.1` with realtime updates: changes made by others appear in open tabs within 1–3 s,
without a page reload. The full specification is [`lantabura/SPEC.md`](lantabura/SPEC.md).

## What is customized

| Where                                        | What                                                         |
| -------------------------------------------- | ------------------------------------------------------------ |
| `apps/realtime/`                             | New service: polls Postgres, sends change events over SSE    |
| `apps/web/lantabura/`                        | Frontend module that applies those events to the open pages  |
| `apps/web/caddy/Caddyfile`                   | No rate limit and one-year caching for `/assets/*`           |
| `apps/proxy/Caddyfile.ce`                    | Real visitor IP from Cloudflare; routes `/realtime/*`        |
| `lantabura/`                                 | Specification, build script, proxy image, deploy, local test |
| Other upstream files (a few lines per place) | Marked with a `lantabura:` comment                           |

Find every edit to an upstream file with:

```bash
git grep -n "lantabura:"
```

JSON files cannot hold comments. Find locale changes with `git diff v1.5.1 -- packages/i18n`. All of them are
listed in [`lantabura/upstream-touchpoints.yml`](lantabura/upstream-touchpoints.yml), which a check compares
with the markers.

Everything else runs the official images, untouched: `api`, `worker`, `beat-worker`, `migrator`,
`live`, `space`, `admin`. The database schema is unchanged.

Keep it that way: new code goes into the Lantabura directories, and every unavoidable edit to an
upstream file stays small and carries the comment. Fork branches start from a release tag and are
not merged into `preview`.

## Build

```bash
lantabura/scripts/build-images.sh <N>          # local build, linux/amd64
lantabura/scripts/build-images.sh <N> --push   # release to ghcr.io/lantabura
```

Images: `plane-web`, `plane-proxy` and `plane-realtime`, tagged `v1.5.1-lb.<N>`. There is no
`latest`, and a pushed tag is never reused.

## Test locally

[`lantabura/local/README.md`](lantabura/local/README.md): a full stack with three users and a
seeded project. The acceptance criteria and the Playwright scripts that run against it are in
[`lantabura/acceptance/`](lantabura/acceptance/README.md) (R1: section 5 of the specification).

## Deploy

[`lantabura/deploy/RUNBOOK.md`](lantabura/deploy/RUNBOOK.md): every `lb.<N>` release, from the laptop (test the
images locally, push the branch, the images and the git tag `v1.5.1-lb.<N>`) to the server (the scripts in
`lantabura/deploy/release/`: back up, pull, swap the three tags, restart, verify, roll back). Treat the server as
production; every push and every server step needs the user's OK. The first deploy and the pending cleanup:
[`lantabura/deploy/first-deploy-lb1.md`](lantabura/deploy/first-deploy-lb1.md).

## Upgrade to a newer Plane

Follow [`.agents/skills/lantabura-plane-upgrade/SKILL.md`](.agents/skills/lantabura-plane-upgrade/SKILL.md)
(Claude Code: `/lantabura-plane-upgrade`; any other agent: tell it to read that file). It covers the release
policy (a minor only after its first patch, security releases at once, a major after its second patch and a
feasibility report, never a release candidate), the choice between merging the tag and porting the fork onto
it, the checks, the migrations test, acceptance on Chromium and Firefox, the report in
`lantabura/upgrades/<tag>.md`, and the deploy, which only happens after explicit permission.

The pieces it uses:

- [`lantabura/upstream-touchpoints.yml`](lantabura/upstream-touchpoints.yml): every edit to an upstream file and
  every upstream file the fork reads. Change it in the same commit as the edit.
- [`lantabura/checks/`](lantabura/checks/README.md): `bun run lantabura/checks/{touchpoints,grants,topics,locales}.ts`.
  They also run in CI. `touchpoints.ts --upstream-diff <old>..<new>` says how much of the fork a release hits.
- [`lantabura/acceptance/`](lantabura/acceptance/README.md): the acceptance criteria and the Playwright scripts
  for the local stack.

A new Plane version runs database migrations. Setting old image tags back does not undo them, so rolling back
across versions means restoring the dump taken before the deploy. When deploying, change `APP_RELEASE` in
Coolify **and** the three `lb` tags in the compose together: `web` and `proxy` no longer follow `APP_RELEASE`,
so changing only one leaves frontend and backend on different versions.

## Decisions

- **Polling, not triggers or CDC.** A read-only role polls every 1.5 s with an overlap window. No
  schema change, trigger or `wal_level` change. The change source is an isolated module, so logical
  replication can replace it later.
- **Server-Sent Events** on the same origin (`/realtime/*`), authenticated with the Plane session
  cookie.
- **Events carry IDs only.** The browser loads data through the Plane API with the user's own
  permissions. Accepted leak: a restricted guest may receive IDs of work items they cannot read.
- **Never disturb the user.** Open peek views, editor text, scroll position and pagination stay. A
  description being edited is not overwritten; a notice offers the latest version. Saving remains
  last writer wins.
- **Fail quietly.** With `realtime` down, Plane behaves like upstream.
- The old full-page auto-reload (`/realtime/client.js`) is removed.

### Phases

| Phase | Scope                                                                    |
| ----- | ------------------------------------------------------------------------ |
| R1    | Boards, peek and detail views, notifications                             |
| R-ID  | Indonesian terminology and Indonesian as the default language            |
| R2    | Project entities: states, labels, cycles, modules, views, members, etc.  |
| R3    | Pages outside a project: Your Work, workspace views, Home, Pages, Intake |

**R-ID trade-off:** the backend's default language is `en`, so the frontend shows Indonesian whenever
the profile says `en`. A user who explicitly picks English also sees Indonesian.
