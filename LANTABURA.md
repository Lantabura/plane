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

JSON files cannot hold comments. Find locale changes with `git diff v1.5.1 -- packages/i18n`.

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
seeded project. The acceptance list is in section 5 of the specification.

## Deploy

[`lantabura/deploy/RUNBOOK.md`](lantabura/deploy/RUNBOOK.md): back up, grant, swap the compose of the
existing Coolify service, verify, roll back. Treat the server as production, and take a `pg_dump`
before every deploy.

## Upgrade to a newer Plane

Wait for the first patch release of a new minor (for example `v1.6.1`), then:

1. Create a new `lantabura/<tag>-...` branch from the current fork branch and merge the upstream tag.
2. Check each marked place (`git grep -n "lantabura:"`) and compare the two Caddyfiles with upstream.
3. Check `apps/realtime` against the new release: the columns it reads (`sql/grants.sql`) still
   exist, and its topic mapping covers every `field`/`verb` that
   `apps/api/plane/bgtasks/issue_activities_task.py` writes.
4. Update the version in `lantabura/scripts/build-images.sh`, `lantabura/docker/proxy.Dockerfile`,
   `lantabura/local/docker-compose.yml` and `lantabura/deploy/compose.yml`.
5. Run the checks (`pnpm check`, `bun test` in `apps/realtime`, `pnpm --filter=web test`) and the
   acceptance list on the local stack.
6. Deploy. Change `APP_RELEASE` in Coolify **and** the three `lb` tags in the compose together:
   `web` and `proxy` no longer follow `APP_RELEASE`, so changing only one leaves frontend and backend
   on different versions.

A new Plane version runs database migrations. Setting old image tags back does not undo them, so
rolling back across versions means restoring the dump taken before the deploy.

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
