# Lantabura Plane fork: specification (R1 realtime + R-ID)

Status: final, agreed with the owner on 2026-12-11. Base: tag `v1.5.1`, branch `lantabura/v1.5.1-realtime`.
This file is the single source of truth for the sub-agents. Where a fact below turns out to be
wrong in the code, follow the code, keep the intent, and note the deviation in your final report.

## 0. Goal and hard requirements

When someone changes data in Plane (moves a card, edits assignee/label, comments, deletes, etc.),
every other open tab or device of every authorized user sees it **without a page reload**,
within **1–3 s**. Open peek views, typing in editors, scroll position and pagination must not be
disturbed. The old full-page auto-reload (`/realtime/client.js` injected by Caddy) is removed.

Non-negotiable constraints:

- Only `web` (frontend) and `proxy` (Caddyfile only) are forked. `api`, `worker`, `beat-worker`,
  `live`, `space`, `admin`, the DB schema: official `v1.5.1` images, untouched.
- No DB schema changes, no triggers, no `wal_level` change. The only DB writes are read-only
  `GRANT`s for role `plane_realtime` and the one-off `profiles.language` update in R-ID.
- Keep the diff to upstream files minimal. Lantabura code lives in:
  - `apps/realtime/` (new service),
  - `apps/web/lantabura/` (frontend module),
  - `lantabura/` (infra: scripts, SQL, deploy, local stack, docs).
    Every edit to an upstream file is as small as possible and carries a `// lantabura:` (or
    `# lantabura:`) comment so it can be found with `git grep -n lantabura:` during upgrades.
- New `.ts`/`.tsx`/`.py` files start with the header from `COPYRIGHT.txt`, in a `/** ... */` block
  like the existing files.
- User-facing strings go through `t()`; new keys exist in **all** locales under
  `packages/i18n/src/locales/*` (proper translations, not English copies, except product terms
  from the glossary in section 6).
- Nothing is pushed to GitHub or GHCR, nothing is changed on the server, by any sub-agent.
  SSH to `lantabura-staging@192.168.1.200` is allowed for **read-only** inspection only.
- Do not commit secrets. Use placeholders such as `${REALTIME_DB_PASSWORD}`.

Phases: **R1** (this spec, sections 1–5) → **R-ID** (section 6) → R2 (project entities: states,
labels, cycles, modules, views, estimates, members, project settings) → R3 (pages outside a
project: Your Work/profile, workspace views, Home, Pages list, Intake). R2/R3 frontend handling
is out of scope now, but the server already emits their events (section 2).

## 1. Architecture

```
browser tab ──EventSource /realtime/events──► proxy (Caddy) ──► realtime:3000 (Bun, apps/realtime)
     │                                                              │ polls every 1.5 s
     └──── normal Plane API calls (/api/...) with session cookie    ▼
                                                        Postgres (role plane_realtime, SELECT on id/time columns only)
```

- Transport: **SSE**, same origin, path `/realtime/*`, session cookie `session-id` is sent.
- Change source: **polling** with a watermark + overlap window (the proven design in the current
  service, see `lantabura/reference/server.ts`). The change source is an isolated module with an
  interface like `ChangeSource { start(onBatch: (rows: ChangeRow[]) => void): void }`, so it can be
  replaced by CDC (logical replication) later without touching the event format or the frontend.
- Events carry **IDs only**. The browser always loads data through the Plane API with the user's
  own cookie, so Plane's permission rules still apply. Accepted leak: a restricted guest may
  receive IDs of work items they cannot read (not their content).

## 2. Server: `apps/realtime` (owner: agent A)

Bun + TypeScript, no framework, `bun:sql` (as in the reference). Env: `PORT` (3000),
`POLL_MS` (1500), `PLANE_API_URL` (`http://api:8000`), `DATABASE_URL` (role `plane_realtime`).
Docker image based on `oven/bun:1.4.5-alpine` (or the newest 1.x alpine at least 2 weeks old), runs
as non-root, `HEALTHCHECK` on `/health`.

### 2.1 Sources to poll (v1.5.1 schema, verify column names against `apps/api/plane/db/models`)

| Source                                                                                                                                              | Why                                                                                                                                                                                                         | Columns needed                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `issue_activities`                                                                                                                                  | Main source: Plane writes one row per issue change (fields, comments, reactions, links, attachments, relations, cycles, modules, archive, delete, intake), via celery in `bgtasks/issue_activities_task.py` | `id, issue_id, project_id, workspace_id, actor_id, field, verb, issue_comment_id, created_at`                            |
| `issues`                                                                                                                                            | `sort_order` (drag reorder) and anything without an activity row; `parent_id` for `sub_issues` of the current and previous parent                                                                           | `id, parent_id, project_id, workspace_id, updated_by_id, updated_at, deleted_at`                                         |
| `cycle_issues`, `module_issues`, `issue_assignees`, `issue_labels`                                                                                  | Safety net; bulk soft-delete (`QuerySet.delete()` = `update(deleted_at=now())`) does **not** bump `updated_at`                                                                                              | `id, issue_id, project_id, updated_by_id, updated_at, deleted_at`                                                        |
| `issue_comments`                                                                                                                                    | Comment edit/delete safety net                                                                                                                                                                              | `id, issue_id, project_id, updated_by_id, updated_at, deleted_at`                                                        |
| `issue_links`                                                                                                                                       | A title-only link edit writes no activity                                                                                                                                                                   | `id, issue_id, project_id, updated_by_id, updated_at, deleted_at`                                                        |
| `notifications`                                                                                                                                     | In-app notifications per receiver, incl. read/archived/snoozed state                                                                                                                                        | `id, receiver_id, workspace_id, created_at, updated_at, deleted_at`                                                      |
| R2 entities: `states`, `labels`, `cycles`, `modules`, `issue_views`, `estimates`, `estimate_points`, `project_members`, `projects`, `project_pages` | Emit `entity` events now; frontend handles them in R2                                                                                                                                                       | `id, project_id, workspace_id (if present), updated_by_id, updated_at, deleted_at` (`projects`: `id, workspace_id, ...`) |
| `workspace_members`                                                                                                                                 | Recipients of workspace events (R3) and auth                                                                                                                                                                | `workspace_id, member_id, is_active, deleted_at, updated_at`                                                             |
| `project_members`                                                                                                                                   | Recipients of project events                                                                                                                                                                                | `project_id, member_id, is_active, deleted_at` (already granted)                                                         |

A row counts as changed when `updated_at > since` **or** `deleted_at > since` (or `created_at`
for append-only `issue_activities`). Use the overlap window plus a de-dup set as in the reference.
Tables are small (issues ~1.9k, activities ~3k rows), so plain scans every 1.5 s are fine. Use one
`UNION ALL` query per poll, or a few, not one per table per client.

### 2.2 Grants: `apps/realtime/sql/grants.sql`

Idempotent SQL that grants exactly the columns above (column-level `GRANT SELECT (cols) ON table`)
to the existing role `plane_realtime`, plus a commented `CREATE ROLE` block for fresh (local)
databases. No other privileges. Also `apps/realtime/sql/verify.sql` that lists the role's column
privileges.

### 2.3 Auth and recipients

- `GET /realtime/events`: resolve user via `GET ${PLANE_API_URL}/api/users/me/` with the request
  cookie (cache 60 s per cookie, do not cache transport errors). Not logged in → `204`. An open
  stream is checked again every `SESSION_RECHECK_MS` (5 min, jittered): a refused session closes the
  stream, an unreachable API or a 5xx keeps it.
- Recipients:
  - `issue` and `entity` events with a `project_id`: active project members (refresh the
    membership cache every 60 s, and immediately when a `project_members` change concerns that user).
    Re-adding a removed member leaves `updated_at` alone, so a per-project checksum of the live
    `project_members` rows is compared on every poll as well; a changed project is treated like a
    changed row for each of its members. Since `lb.4` the same checksum logic
    (`apps/realtime/src/checksum-watch.ts`) also covers estimate points per estimate (`bulk_update` of key
    and value) and the default state per project (`QuerySet.update`); they send `estimate` and `state`
    events like a changed row.
  - A `project_members` change also sends `entity` `e:"project"`, `p:null`, `ids:[projectId]` to that
    user alone (`lb.4`): their own project list changed, and a removed member is no longer in the
    project's audience.
  - `notification`: only `receiver_id`.
  - `workspace` events (for example `projects` created/deleted): active workspace members.

### 2.4 Event contract (v1). Agent B codes against exactly this.

All `data:` payloads are JSON. Every event has `"v":1`.

```
event: hello
data: {"v":1,"me":"<userId>","server_time":"<ISO>"}

event: issue
data: {"v":1,"w":"<workspaceId>","p":"<projectId>","items":[
        {"i":"<issueId>","a":["<actorId>",...],"t":["props","comments",...]}
      ]}

event: notification
data: {"v":1,"w":"<workspaceId>"}

event: entity
data: {"v":1,"w":"<workspaceId>","p":"<projectId|null>","e":"state|label|cycle|module|view|estimate|member|project|page","ids":["<id>",...],"a":["<actorId>",...]}

event: resync
data: {"v":1,"reason":"<text>"}
```

- One `issue` event per project per poll batch; `items` grouped per issue; `a` = distinct actors
  (may contain `null` for system changes); `t` = **topics**, the union for that issue in the batch:
  - `props`: anything shown on a card or the properties panel (name, state, priority, assignees,
    labels, dates, parent, estimate, cycle, module, archive, sort order, create, delete, restore).
  - `description`: description changed.
  - `comments`: comment created/updated/deleted (also comment reactions, because Plane returns them
    with comments).
  - `reactions`: issue reaction.
  - `links`, `attachments`, `relations` (relates_to/blocked_by/blocking/duplicate/start_before/finish_before ...),
    `sub_issues` (a child's parent changed: emit `sub_issues` for the **parent** issue id(s) too,
    old and new, using `old_identifier`/`new_identifier` when the activity has them, else just the child).
  - `activity`: always present when an `issue_activities` row contributed (the activity list must refresh).
    Map every `field`/`verb` combination written by `issue_activities_task.py` in v1.5.1 to topics.
    Put the mapping in one table-driven module with unit tests. Unknown fields → `props` + `activity`.
- `resync` is sent when the server cannot guarantee completeness (watermark gap after a DB error
  longer than the overlap window, or after startup if needed). The client then does a full catch-up.
- Keep sending `: ping` comments every 20 s (Cloudflare idle limit 100 s), `retry: 5000`.
- `/realtime/health` → `{ok, clients, lastPollOk, lastPollMs, avgPollMs, maxPollMs}`, 200/503. It is
  public, so error texts are only logged.
- `/realtime/client.js` is **not** served anymore (return 404). The old injection is removed.

### 2.5 Tests

`bun test`: topic mapping, row → event grouping, recipient filtering, watermark/overlap de-dup.
No live DB needed (inject rows).

## 3. Frontend: `apps/web/lantabura/` (owner: agent B)

### 3.1 Research already done (v1.5.1 paths)

- Issue data: `apps/web/store/issue/issue.store.ts` (`issuesMap`; `addIssue` merges,
  `updateIssue` stamps `updated_at = now` on the client, `removeIssue`).
- Board stores (`projectIssues`, `cycleIssues`, `moduleIssues`, `projectViewIssues`, ...) extend
  `apps/web/store/issue/helpers/base-issues.store.ts`:
  - `issueUpdate(ws, projectId, issueId, data, shouldSync=false)` updates `issuesMap` **and**
    moves the id between groups/sub-groups and re-sorts, without an API call.
  - `addIssue(issue, true)`, `removeIssueFromList(issueId)`, `updateIssueList(...)`.
  - `fetchIssuesWithExistingPagination(..., "mutation")` **clears** the board first (flicker, loses
    pagination). Use it only as a fallback (more than 50 changed ids, or `resync`/reconnect catch-up).
- Active store type: `apps/web/hooks/use-issue-layout-store.ts` (`useIssueStoreType`, `useIssuesStore`).
- Fetch a set of issues in board format:
  `GET /api/workspaces/{slug}/projects/{projectId}/issues/list/?issues=a,b,c`
  (`IssueService.retrieveIssues`). The backend (`IssueListEndpoint`) uses `Issue.issue_objects`
  (excludes deleted/archived/draft) and accepts the rich filter param `filters` (JSON) like the
  board query, so a missing id means: deleted, archived or no longer matching the active filters
  → remove from the active list. It returns no `description_html`, so editors are not touched.
- Peek/detail sub-stores in `apps/web/store/issue/issue-details/`: `fetchComments` and
  `fetchActivities` are incremental (`created_at__gt`), so they only append. Edited/deleted
  comments need a full refetch + reconcile (replace the issue's comment id list and map entries,
  drop removed ids). `fetchReactions`, `fetchLinks`, `fetchAttachments`, `fetchRelations`,
  `fetchSubIssues` exist.
- Work item descriptions are **not** collaborative in v1.5.1 (only Pages use `live`).
- Notifications: `apps/web/store/notifications/workspace-notifications.store.ts`
  (`getUnreadNotificationsCount`, `getNotifications`), today only refreshed by SWR on focus.

### 3.2 Behaviour

- Catch-up and large batches patch the board in place (loaded ids plus `v2/issues/?updated_at__gt=`),
  because the fallback refetch clears the board and loses scroll position and loaded pages.
- One `EventSource('/realtime/events')` per tab, created in a provider mounted once at the
  workspace level (so notifications work on every page). Reconnect: native retry, plus own
  backoff 5 s → 10 s → 30 s → 60 s max when the server answers 204/error. On every (re)connect
  after the first, and on `resync`, do a **catch-up**: refresh the active board (fallback refetch),
  the open peek/detail (all topics), and notifications.
- `issue` events for the project currently shown (route `projectId`), **or** for the issue open in
  peek/detail (any route):
  - Debounce ~300 ms, merge ids and topics, at most ~1 API request per second per tab.
  - Own-tab deferral: if `issuesMap[id].updated_at` was stamped by this tab within the last 4 s
    (client clock; `updateIssue` stamps `now`), postpone that id until 4 s have passed, then process
    it. Never drop it (the same user on another device must still update). Also postpone ids whose
    card is being dragged until the drag ends.
  - `props` → one `issues/list/?issues=…&filters=<active rich filters>` call for the active board
    store, then per id: present and in store → `issueUpdate(..., false)` with the server fields;
    present and not in store → `addIssue` (for cycle/module stores only if `cycle_id`/`module_ids`
    match the current cycle/module); missing → `removeIssueFromList` (keep it in `issuesMap` if it is
    open in peek). More than 50 ids → fallback refetch.
  - Open peek/detail for issue X: `props` → upsert X via the same list endpoint (no filters) into
    `issuesMap`; `activity` → `fetchActivities`; `comments` → full reconcile; `reactions`,
    `links`, `attachments`, `relations`, `sub_issues` → their fetch functions.
  - `description` for the open issue: fetch the issue detail. If the description editor is **not**
    focused and has no unsaved changes, replace the content (store + editor). Otherwise do not touch
    it; show a small inline notice `t("lantabura.realtime.description_changed_by", {name})` with a
    "load latest" action. Saving keeps Plane's current behaviour (last writer wins).
  - Remote-change highlight: cards changed by someone else (`a` does not equal only me, or my own
    change came from another device, meaning it was not deferred by the 4 s rule) get a subtle
    highlight for ~1.5 s (theme tokens, respects `prefers-reduced-motion`). Implement with a small
    observable set in `apps/web/lantabura/`, plus one class hook in the card components.
- `notification` for the current workspace → `getUnreadNotificationsCount(slug)` and refresh the
  notification list without resetting scroll (use the store's existing non-init loader).
- `entity`/`workspace` events: ignored in R1 (log at debug level only). R2 (`v1.5.1-lb.3`) handles the
  kinds `state`, `label`, `cycle`, `module` and `member` in `apps/web/lantabura/realtime/entity-sync.ts`:
  the whole list of that project is refetched with the store's own fetch function (the stores only add,
  so entries gone from the response are dropped), debounced 300 ms per kind and project, one request in
  flight plus one trailing, and only for lists this tab has loaded. A work item that names a state,
  label, cycle, module or assignee the loaded list lacks triggers the same refetch, so a lost or late
  entity event does not leave a card without its column. R3 (`v1.5.1-lb.4`): `estimate` uses the same
  path; `project` refetches the project list (`project-sync.ts`: sidebar, a project this user lost shows a
  toast and leaves its pages); `view` and the `issue` events of all projects drive Your Work, the
  workspace views and the view lists (`page-sync.ts`), patched in place with the highlight. R3 part 2 (`v1.5.1-lb.5`):
  an open workspace or project view shows its filters, display filters and display properties as saved
  elsewhere, unless the user has unsaved changes (then a toast names who changed it); the lists outside the
  board run the safety net; a `project` event naming the open project fetches its detail; Intake
  (`intake-sync.ts`), the Pages list and the open page (`pages-sync.ts`) and Home (`home-sync.ts`) follow
  their events. `page` events come from a checksum per (page, project) over name, access, lock, archive,
  parent, owner and deletes (`apps/realtime/src/page-watch.ts`), not from `updated_at`: archiving sets the date
  `archived_at` with raw SQL, and every saved description moves `updated_at`. A private page goes to its owner
  alone, except once when it turns private (so it leaves the others' lists).
- If the realtime service is down, Plane works exactly as upstream; no banner, no error toasts.
- Rate limit: realtime traffic never hits the `web` container (limit 300/min/IP there); SSE goes to
  `realtime`, data to `api` (no limit for logged-in users). Keep request volume low anyway.

### 3.3 Code layout

- `apps/web/lantabura/realtime/`: `connection.ts` (EventSource + backoff), `contract.ts` (event
  types, mirrors 2.4), `scheduler.ts` (debounce, own-tab deferral, rate cap: pure, unit-tested),
  `board-sync.ts`, `detail-sync.ts`, `notification-sync.ts`, `highlight.ts`,
  `provider.tsx` / `use-realtime.ts`.
- Touch points in upstream files: mount the provider in the workspace layout, the card highlight
  class, and the description notice. Each one is a few lines with `// lantabura:`.
- Tests: add `vitest` (`catalog:` version) to `apps/web` devDependencies with a minimal config that
  only includes `apps/web/lantabura/**/*.test.ts`, plus `"test": "vitest run"`. Test the pure
  modules (scheduler, reconcile decisions, comment reconcile, contract parsing).
- `pnpm --filter=web check:types` and lint must pass for the files you touch.

## 4. Infra (owner: agent C)

- `apps/web/caddy/Caddyfile`: upstream file plus Lantabura changes (from the live server):
  rate limit 300/min per `{client_ip}` for everything **except** `/assets/*`; `Cache-Control:
public, max-age=31536000, immutable` on existing files under `/assets/*`. No SPA-shell injection.
  Keep `trusted_proxies static private_ranges`.
- `apps/proxy/Caddyfile.ce`: upstream plus `Cf-Connecting-Ip` → `X-Forwarded-For` (when present),
  and `reverse_proxy /realtime/* realtime:3000 { flush_interval -1 }` before the `/*` web route.
- `lantabura/docker/proxy.Dockerfile`: `FROM makeplane/plane-proxy:v1.5.1` + COPY that Caddyfile to
  the path the official image uses (`/etc/caddy/Caddyfile`; verify).
- `lantabura/scripts/build-images.sh <N> [--push]`: builds, tags
  `ghcr.io/lantabura/plane-web:v1.5.1-lb.<N>` (from `apps/web/Dockerfile.web`),
  `ghcr.io/lantabura/plane-proxy:v1.5.1-lb.<N>`, `ghcr.io/lantabura/plane-realtime:v1.5.1-lb.<N>`
  (from `apps/realtime/Dockerfile`), `linux/amd64`. Never `latest`. Push only with `--push`.
- `lantabura/deploy/`: the **new** Coolify compose for service `rq9vi9ymq7vqo6yl7iq2qv2g`, derived
  from the current one (read it read-only from the Coolify DB, `services.docker_compose_raw` for
  service id 6), with secrets left as the variables Coolify already uses or as placeholders:
  - `web` and `proxy` images → the `lb.<N>` tags; remove the two Caddyfile bind mounts.
  - add service `realtime` (image `plane-realtime`, env `DATABASE_URL` built from the plane DB host
    and the `plane_realtime` role with `${REALTIME_DB_PASSWORD}`, `PLANE_API_URL=http://api:8000`,
    healthcheck, `depends_on` plane-db and api).
  - every volume key and bind **unchanged** (`pgdata`, `redisdata`, `rabbitmq-data`,
    `proxy-config`, `proxy-data`, `logs-*`, minio bind `/mnt/data/plane/uploads:/export`).
  - `lantabura/deploy/RUNBOOK.md`: pg_dump to `/mnt/data/plane/backups/` (separate disk, no sudo, keep the last 3 release dumps; Coolify keeps daily and weekly ones), grants, compose swap
    (incl. the Coolify gotcha: after changing file volumes run `saveStorageOnServer()` via tinker),
    verify, rollback (old compose + official images), and cleanup after success (delete resource
    `plane-realtime` service id 7 and `local_file_volumes` 5, 6, 7, 8). A diff of old vs new compose.
- `lantabura/local/`: a local test stack (`docker compose`) with the official `v1.5.1` backend
  images + locally built `web`/`proxy`/`realtime`, a fresh DB, `grants.sql` applied with a local
  `plane_realtime` role, and `seed` script creating 3 users (A, B, C), 1 workspace, 1 project with
  ~40 work items, states, labels, 1 cycle, 1 module, all via the Plane API (or Django management
  shell in the api container). `README.md` with start/stop/reset and the login credentials (local only).
- `LANTABURA.md` at repo root: what is customized and where (`git grep -n lantabura:`), how to build,
  deploy, upgrade (merge the upstream tag at its first patch release, re-run checks), and the decisions
  summary from this spec.

## 5. R1 acceptance (manual, local stack, two or three browsers, no reloads, ≤3 s)

1. A drags a card to another column → it moves in B, with a short highlight.
2. A sets assignee to B → B's badge/inbox update; C with the peek open sees the new assignee and the activity.
3. A creates/edits/deletes a comment → B's open peek follows; B's in-progress comment/description text is never lost.
4. A creates/deletes/archives a work item → appears/disappears in B.
5. Label, priority, dates, cycle, module changes → card and peek in B follow; cycle/module pages add/remove the card.
6. Links, attachments, reactions, relations, sub-work items update in B's peek.
7. A reads a notification on device 1 → badge on A's device 2 decreases.
8. `realtime` stopped → Plane works normally; started again → B catches up without reload.
9. Own changes never make a card jump back or flicker.

## 6. R-ID (owner: agent D, separate branch, released after R1)

- Fix Indonesian terminology in `packages/i18n/src/locales/id/*.json` only (values, never keys),
  conversational register with **"kamu"**. Glossary:
  - Keep English: Work item, Sub-work item, Cycle, Module, Backlog, Intake, Epic, Estimate (point),
    Label, Wiki, Pages, Views, Workspace, Project, Sticky.
  - Translate: Assignee → **Penanggung jawab**, Priority → Prioritas, Due date → **Tenggat**,
    Start date → Tanggal mulai, Archive → Arsip, Comment → Komentar, Activity → Aktivitas,
    Notification → Notifikasi, State → **Status**.
  - Example: "Work item ini di-assign ke kamu" → "Kamu menjadi penanggung jawab work item ini".
    Keep placeholders, ICU plurals and tags intact; `pnpm --filter=@plane/i18n sync:check` must pass.
- Default language Indonesian:
  - `lantabura/sql/set-language-id.sql` (`UPDATE profiles SET language='id' WHERE language='en'` +
    a revert statement; verify table/column names);
  - frontend: when the user profile language is the backend default `en`, use `id`
    (minimal `// lantabura:` change where the app applies the profile language). Accepted trade-off:
    a user who explicitly picks English is shown Indonesian. Document it in `LANTABURA.md`.
- Do not translate hardcoded (non-`t()`) strings in upstream components.
