# Lantabura fork of Plane

Plane `v1.5.3` with realtime updates: changes made by others appear in open tabs within 1–3 s,
without a page reload. The full specification is [`lantabura/SPEC.md`](lantabura/SPEC.md).
What runs on the server now, what is next and what waits for a decision:
[`lantabura/STATUS.md`](lantabura/STATUS.md). Read it before you start.

## Working rules

These hold for every person and every coding agent working on the fork.

- **Local work is free:** branches, commits, merges, local image builds, the local stack, Playwright, restoring a
  production dump into the local stack (delete it afterwards and say so).
- **Ask first, every time, per step:** any push (branch, tag, images to GHCR), downloading a production dump, and
  anything on the staging or production server (ssh, Coolify, docker there). Report the result first, then ask.
  Permission for one step does not cover the next, and an earlier "go ahead" does not cover a later push.
- **Data on the server is never deleted without the owner's OK per item:** dumps, Docker or Coolify volumes.
  **Never delete Coolify `local_file_volumes` id 4** (minio uploads). Take a `pg_dump` before every deploy.
- **Branches:** the fork is `lantabura/v1.5.3-realtime` (before `lb.9`: `lantabura/v1.5.1-realtime`). Work on a `lantabura/<topic>` branch cut from it; never
  merge into `preview` or open a PR to upstream. Commits: conventional style, scope `lantabura` for docs and
  tooling (`chore(lantabura): ...`), the app's scope for code (`feat(web): ...`, `fix(realtime): ...`).
- **Upstream files:** keep every edit small, mark it with a `lantabura:` comment, and list it in
  `lantabura/upstream-touchpoints.yml` in the same commit (`bun run lantabura/checks/touchpoints.ts` checks it).
- **Changing an upstream component:** pick the first option that works.
  1. **Wrap it.** A component in `apps/web/lantabura/` renders the upstream one and adds props, markup around it,
     or hooks. Upstream fixes keep flowing in.
  2. **Copy it and swap one import.** When wrapping cannot do it, copy the component into `apps/web/lantabura/`,
     change the copy, and point the upstream caller at it with a single import line marked `lantabura:`. The
     upstream component file stays untouched. Record the copy's origin in `upstream-touchpoints.yml` (which
     upstream file, copied at which tag, why) so an upgrade shows when the original changed; the first copy adds
     that section and the check for it.
  3. **A bundler alias** (`resolve.alias` in `apps/web/vite.config.ts`) only when one component is imported in many
     places, because the swap is invisible in the code.

  Never comment out upstream code to replace it: the commented block still conflicts on merge, and it hides
  upstream fixes and prop changes from the typecheck.

- **Plane's commercial interface stays hidden** for every role: selling (prices, plans, upgrades, sales) and
  promotion (GitHub star, forum, social media, changelog). The name, the logo and the documentation links stay. Hide
  with the pieces in `apps/web/lantabura/branding/`; `lantabura/checks/branding.ts` guards it. Never raise its
  baseline just to get green. Scope: [`lantabura/ui-ux/FEEDBACK-3.md`](lantabura/ui-ux/FEEDBACK-3.md).
- **Every release has a release note**, patches included: plain Indonesian for people who are not technical, in
  `apps/web/lantabura/release-notes/notes.ts`. The owner approves the wording before the images are built
  (`lantabura/deploy/RUNBOOK.md`, A.2); `build-images.sh` refuses a release without a note.
- **Before a release:** the unit tests, the five checks, `pnpm check`, and acceptance on Chromium and Firefox pass
  locally. A failure is reported, never worked around or hidden by weakening a check.
- **Subagents:** ask the owner how many and which model. The original owner allows at most two (Sonnet 5.5, high
  effort on Claude) because of the token budget.
- **Language:** reply in the language the user writes in (the team writes Indonesian). Code, commits and files
  stay English. Indonesian UI strings follow the glossary in [`lantabura/R-ID.md`](lantabura/R-ID.md) and
  `SPEC.md` section 6.

## Setup

On a new machine (Linux x86_64; the images are `linux/amd64`):

- Node `22.22.0` (`.node-version`) and pnpm from `packageManager` in `package.json` (`corepack enable pnpm`).
- Bun `1.4.5` for `apps/realtime` and `lantabura/checks` (with mise: `mise x bun@1.4.5 -- bun ...`).
- Docker with compose and buildx, for the local stack and the image builds.
- Playwright browsers for `lantabura/acceptance`: `cd lantabura/acceptance && npm ci && node browsers.mjs`; when one
  is missing, `npx playwright@1.56.1 install chromium firefox` (always this version).
- `pnpm install`, then the tests: `bun test` in `apps/realtime`, `pnpm --filter=web test`,
  `pnpm --filter=@plane/services exec vitest run src/file/lantabura` (needs `pnpm --filter=@plane/constants... run build` once),
  `bun test lantabura/checks`. CI runs the same (`.github/workflows/lantabura-tests.yml`) on every push to
  `lantabura/**`; it reports but does not block a merge.
- Access to GitHub, GHCR and the server: [`lantabura/STATUS.md`](lantabura/STATUS.md), "Access a maintainer needs".

## What is customized

| Where                                        | What                                                         |
| -------------------------------------------- | ------------------------------------------------------------ |
| `apps/realtime/`                             | New service: polls Postgres, sends change events over SSE    |
| `apps/web/lantabura/`                        | Frontend module that applies those events to the open pages  |
| `apps/web/lantabura/branding/`               | Hides Plane's commercial and promotional interface           |
| `apps/web/lantabura/release-notes/`          | The fork's own "What's new" window and its notes             |
| `apps/web/caddy/Caddyfile`                   | No rate limit for `/assets/*`                                |
| `apps/proxy/Caddyfile.ce`                    | Real visitor IP from Cloudflare; routes `/realtime/*`        |
| `lantabura/`                                 | Specification, build script, proxy image, deploy, local test |
| Other upstream files (a few lines per place) | Marked with a `lantabura:` comment                           |

Find every edit to an upstream file with:

```bash
git grep -n "lantabura:"
```

JSON files cannot hold comments. Find locale changes with `git diff v1.5.3 -- packages/i18n`. All of them are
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

Images: `plane-web`, `plane-proxy` and `plane-realtime`, tagged `v1.5.3-lb.<N>`. There is no
`latest`, and a pushed tag is never reused.

## Test locally

[`lantabura/local/README.md`](lantabura/local/README.md): a full stack with three users and a
seeded project. The acceptance criteria and the Playwright scripts that run against it are in
[`lantabura/acceptance/`](lantabura/acceptance/README.md) (R1: section 5 of the specification).

## Deploy

[`lantabura/deploy/RUNBOOK.md`](lantabura/deploy/RUNBOOK.md): every `lb.<N>` release, from the laptop (test the
images locally, push the branch, the images and the git tag `v1.5.3-lb.<N>`) to the server (the scripts in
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
- [`lantabura/checks/`](lantabura/checks/README.md):
  `bun run lantabura/checks/{touchpoints,grants,topics,locales,branding}.ts`. They also run in CI.
  `touchpoints.ts --upstream-diff <old>..<new>` says how much of the fork a release hits.
- [`lantabura/acceptance/`](lantabura/acceptance/README.md): the acceptance criteria and the Playwright scripts
  for the local stack.
- [`lantabura/upgrades/`](lantabura/upgrades/README.md): the report of every upgrade, with the lessons that the next one
  starts from.

The dump before a deploy is always taken; a rollback restores it only when the newer Plane brought new database
migrations (the skill's `deploy.md`, "Rollback").

## Move data from another app

Read [`lantabura/migrations/README.md`](lantabura/migrations/README.md) first: the steps, the mapping, what an import straight into the
database must do itself, how to verify, and the lessons of the earlier moves.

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
