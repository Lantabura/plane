# plane-realtime

Tells open Plane tabs what changed. It polls the Plane database with a read-only role and pushes
IDs (never content) over Server-Sent Events to the users allowed to know about them. The browser
then loads the data through the Plane API with its own session.

The event format is the contract in [`lantabura/SPEC.md`, section 2.4](../../lantabura/SPEC.md);
its TypeScript form is [`src/types.ts`](src/types.ts).

## Environment

| Variable             | Default           | Meaning                                                                                                        |
| -------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | required          | `postgresql://plane_realtime:<password>@<host>:5432/<db>`. URL-encode special characters.                      |
| `PLANE_API_URL`      | `http://api:8000` | Where to ask who owns a session cookie. The API's `ALLOWED_HOSTS` must accept the host in this URL.            |
| `PORT`               | `3000`            | HTTP port.                                                                                                     |
| `POLL_MS`            | `1500`            | Pause between two polls.                                                                                       |
| `SESSION_RECHECK_MS` | `300000`          | How often an open stream's session cookie is checked again (each stream ±20 %, so they do not check together). |
| `SLOW_POLL_MS`       | `500`             | A poll slower than this logs a warning (`console.warn`), at most one a minute.                                 |

## Database role

After Plane's migrations, create the role once and apply the column grants (idempotent):

```sh
psql -v ON_ERROR_STOP=1 -c "CREATE ROLE plane_realtime LOGIN PASSWORD '…';"   # only if it is missing
psql -v ON_ERROR_STOP=1 -f sql/grants.sql
psql -f sql/verify.sql
```

Run `grants.sql` again after an upgrade of this service: a missing column grant stops every poll
(`/health` answers 503; the Postgres error is in the container log).

## Endpoints

Each path works with and without the `/realtime` prefix.

| Path               | Answer                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `/realtime/events` | SSE stream: `hello`, then `issue`, `notification`, `entity`, `resync`; `: ping` every 20 s. `204` not logged in, `503` unavailable.         |
| `/realtime/health` | `{ok, clients, lastPollOk, lastPollMs, avgPollMs, maxPollMs}`; `200`, or `503` when polling has stopped. Public, so errors are only logged. |

A reverse proxy must not buffer the stream (Caddy: `flush_interval -1`).

## Behaviour to know about

- The service keeps no history. A client catches up by itself after every reconnect.
- It remembers each sub work item's parent (loaded at startup), so the previous parent also refreshes.
- `resync` follows a database outage longer than the 5 s overlap window.
- Membership is cached for 60 s and reloaded at once when a membership row changes. Plane re-adds
  a removed project member with `bulk_update`, which leaves `updated_at` alone, so every poll also
  compares one checksum per project over its live `project_members` rows (`member-watch.ts`). A
  changed project expires the cache of its members and sends the usual `entity` event (`e: "member"`).
  The first poll only records the checksums. Workspace members are not covered by this.
- The session is checked when the stream opens and again every `SESSION_RECHECK_MS`. A refused
  session (401/403, or another user) closes the stream, and the browser's reconnect is then told
  `204`. If the Plane API is unreachable or answers 5xx, the stream stays open and the next check tries
  again. Streams that share a cookie share one answer for 60 s, so tabs of one session cost one request.
- `/health` timings are in milliseconds (to a tenth): `lastPollMs` is the last poll, `avgPollMs` the
  average of the last 100 polls, `maxPollMs` the maximum since the start. A failed poll counts too.
- Run one instance. Each instance polls on its own, which is correct but repeats the work.

## Layout

| File                    | Role                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| `src/change-source.ts`  | `ChangeSource` interface, polling, watermark and de-dup               |
| `src/db.ts`             | All SQL                                                               |
| `src/topics.ts`         | Activity field to topics                                              |
| `src/grouping.ts`       | Changed rows to events and audiences                                  |
| `src/parents.ts`        | Current and previous parent of sub work items                         |
| `src/membership.ts`     | Membership cache                                                      |
| `src/checksum-watch.ts` | Checksums for changes without `updated_at` (estimates, default state) |
| `src/member-watch.ts`   | Checksum of project members, on top of `checksum-watch.ts`            |
| `src/poll-stats.ts`     | Poll durations and the slow poll warning                              |
| `src/session-watch.ts`  | Rechecks the session of an open stream                                |
| `src/hub.ts`            | Connected clients and delivery                                        |
| `src/auth.ts`           | Session cookie to user                                                |
| `src/server.ts`         | HTTP and SSE                                                          |

To replace polling (for example with logical replication), implement `ChangeSource` and have it
produce `ChangeRow`s. Events and the frontend stay as they are.

## Development

No dependencies and no `package.json`, so this folder is not part of the pnpm workspace.

```sh
bun test                                     # no database needed
DATABASE_URL=postgresql://… bun src/main.ts
docker build -t plane-realtime apps/realtime # from the repository root
```
