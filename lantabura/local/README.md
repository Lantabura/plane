# Local test stack

Official `v1.5.3` backend images plus the locally built Lantabura `web`, `proxy` and `realtime`
images, on a fresh database. **Local only: every password here is public.**

Run all commands from the repository root. `dc` stands for
`docker compose -f lantabura/local/docker-compose.yml`:

```bash
dc() { docker compose -f lantabura/local/docker-compose.yml "$@"; }
```

## Start

```bash
lantabura/scripts/build-images.sh 9     # builds the three local images (the web build takes a while)
dc up -d                                # migrate, create the DB role, seed, start
dc logs -f seed                         # ends with the login line
```

Open <http://localhost:8080>.

| User | Email           | Password         | Role             |
| ---- | --------------- | ---------------- | ---------------- |
| A    | `a@example.com` | `LocalOnly-123!` | workspace admin  |
| B    | `b@example.com` | `LocalOnly-123!` | workspace member |
| C    | `c@example.com` | `LocalOnly-123!` | workspace member |

Workspace `lantabura-local`, project **Realtime Test** (`RT`): 40 work items, 6 states, 4 labels,
Cycle 1, Module 1.

Users share cookies within one browser profile, so test with separate browsers, profiles or private
windows.

## Stop and reset

```bash
dc stop              # keep the data
dc up -d             # start again
dc down              # remove containers, keep the data
dc down -v           # reset: delete the database and uploads
```

## Variations

- **Other image tags:** set `WEB_IMAGE`, `PROXY_IMAGE`, `REALTIME_IMAGE`, on every `dc up`. Without them the compose file
  starts its default tag (`lb.9`), whatever was built last.
- **Without your own web or realtime build** (backend smoke test; name the services so that
  `realtime` is left out):
  `WEB_IMAGE=makeplane/plane-frontend:v1.5.3 dc up -d proxy beat-worker seed db-grants`.
- **Rebuild one image:** `IMAGES=web lantabura/scripts/build-images.sh 9 && dc up -d web`.
- **Pages (`live`), `/spaces`, `/god-mode`:** `dc --profile extras up -d`.
- **Another upload limit** (bytes; default 5 MB): `FILE_SIZE_LIMIT=52428800 dc up -d`. No image build. The API caches the
  value for 2 hours, so on a running stack also clear it: `dc exec plane-redis valkey-cli FLUSHALL`.
- **Another port or a second device:**
  `LB_PORT=8090 LB_URL=http://<this-machine-ip>:8090 LB_BIND=0.0.0.0 dc up -d`. Plane only accepts
  logins from the address in `LB_URL`. `LB_BIND=0.0.0.0` exposes the public passwords to your LAN.

## Realtime checks

```bash
curl -s http://localhost:8080/realtime/health     # {"ok":true,...}
dc logs -f realtime
dc stop realtime                                  # acceptance test 8: Plane must keep working
dc start realtime
```

The acceptance list is in `lantabura/SPEC.md`, section 5. If the `plane_realtime` grants change,
apply them again with `dc up -d --force-recreate db-grants`.
