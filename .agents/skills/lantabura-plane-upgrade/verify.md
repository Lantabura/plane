# Verify

Run on the upgrade branch after merge or port. Collect every result for the report. A red item is a stop
(SKILL.md, "Rules that always apply"): say what failed, do not weaken the check, ask.

## 1. Fork checks, tests, lint

```bash
pnpm install --frozen-lockfile
bun run lantabura/checks/touchpoints.ts
bun run lantabura/checks/grants.ts
bun run lantabura/checks/topics.ts
bun run lantabura/checks/locales.ts
bun run lantabura/checks/branding.ts   # new commercial interface: hide it, do not raise the baseline
bun test lantabura/checks
pnpm --filter=@plane/i18n sync:check
(cd apps/realtime && bun test)
pnpm --filter=web test
pnpm --filter=@plane/constants... run build && pnpm --filter=@plane/services test
pnpm check                         # format, lint, types of the whole repo; slow
```

`lantabura/checks/README.md` says what each check means. New `.ts`/`.tsx`/`.py` files need the copyright header
(`COPYRIGHT_CHECK.md`). `pnpm fix:format` may reformat upstream files: run it on the files you touched
(`pnpm exec oxfmt <files>`), never on the whole repo.

CI (`.github/workflows/lantabura-tests.yml`) runs a subset of these commands, so they are not run twice. It starts from a
clean clone, where no package is built: when a fork test gets a new import from a `@plane/*` package, check that the
workflow builds that package first.

## 2. Local stack of the new version

Build the images (`lantabura/scripts/build-images.sh <N>`, local only), then start the stack on its own project
name and port, so it never clashes with another stack:

```bash
export PLANE_VERSION=$TAG LB_PORT=8093 LB_URL=http://localhost:8093   # 8091 and 8092 belong to the acceptance
export WEB_IMAGE=ghcr.io/lantabura/plane-web:$TAG-lb.$N PROXY_IMAGE=ghcr.io/lantabura/plane-proxy:$TAG-lb.$N \
       REALTIME_IMAGE=ghcr.io/lantabura/plane-realtime:$TAG-lb.$N
dc() { docker compose -p plane-lb-upgrade -f lantabura/local/docker-compose.yml "$@"; }
dc down -v                      # fresh database
```

The backend, space, admin and live images are the **official** ones for `$TAG` (`PLANE_VERSION`); they must exist
on Docker Hub. A missing tag is a stop. Check before the build:

```bash
for i in plane-backend plane-frontend plane-proxy plane-space plane-admin plane-live; do
  docker manifest inspect makeplane/$i:$TAG >/dev/null 2>&1 && echo "ok $i" || echo "MISSING $i"
done
```

**Login limit per visitor.** The API counts login attempts per address, and `NUM_PROXIES` decides which address it
sees. Check it on this stack, with the limit lowered to 10 a minute:

```bash
limit=$(mktemp --suffix=.yml)
echo 'services: { api: { environment: { AUTHENTICATION_RATE_LIMIT: 10/minute } } }' > "$limit"
dc -f "$limit" up -d
until curl -fs -o /dev/null $LB_URL/api/instances/; do sleep 2; done
try() { curl -s -o /dev/null -w '%{http_code} ' -H "Cf-Connecting-Ip: $1" -H 'Content-Type: application/json' \
  -d '{"email":"a@example.com"}' $LB_URL/auth/email-check/; }
for _ in $(seq 12); do try 203.0.113.1; done; echo; try 203.0.113.2     # ten 200, two 429; then 200
dc up -d                                                                # the normal limit again
```

A 429 for the second visitor means that all visitors share one counter: a stop.

## 3. Migrations

The new version runs its migrations when `migrator` starts. Do A always, B when there is a dump, C when the migrations
diff (SKILL.md section 2) is empty.

**A. Fresh database** (always): `dc up -d` and watch it come up.

```bash
dc up -d && dc logs --no-color migrator | tail -20
dc exec api python manage.py showmigrations 2>/dev/null | grep -c '\[ \]'    # must print 0
dc logs db-grants | tail -5                                                   # grants.sql applied without error
curl -s $LB_URL/realtime/health                                               # {"ok":true,...}
```

**B. Over a restored production dump** (ideal, because that is what production does). The dump is production
user data. **Downloading it is a server action: ask the user for permission** (or let them put it on this
machine themselves). It must come from the version the fork runs now (`$BASE`). Keep it outside the repository
(for example `~/lantabura-dump/`, mode 600).

```bash
dc down -v
dc up -d plane-db                           # an empty database to restore into
dc exec -T plane-db pg_restore -U plane -d plane --no-owner --no-acl --clean --if-exists < ~/lantabura-dump/plane.dump
dc up -d migrator                            # with PLANE_VERSION=$TAG exported: this is the migration under test
dc logs --no-color migrator | tail -30       # success: exit 0, "Applying db.00xx ... OK"
dc up -d                                     # api, worker, realtime, web, proxy
dc exec api python manage.py showmigrations 2>/dev/null | grep -c '\[ \]'    # 0
```

The restored data has the production users and no known passwords, so `seed` adds the local users `a`, `b`,
`c` and the project `Realtime Test` (workspace `lantabura-local`) on top: local only. Check that `grants.sql`
applied (`dc logs db-grants`) and that `/realtime/health` is `ok` on the real data. When the migration fails or
changes a column the fork reads: **stop and ask**.

Without a dump say so in the report: "migrations tested on a freshly seeded database only". List the new
migrations (the migrations diff), and what they change in a table the fork reads (`apps/realtime/sql/grants.sql`).

**When the dump work is finished, delete it:** `dc down -v`, then remove the dump file(s) and any copy you made
(`shred -u` or `rm`), and check `ls ~/lantabura-dump`. Write the deletion in the report (what, where, when). The
dump never goes into git, an image or a log.

**C. The way back without a restore.** Run the old release, the new one and the old one again on one database. `M` is the
release that runs on the server now:

```bash
use() { export PLANE_VERSION=$1; for i in web proxy realtime; do export "${i^^}_IMAGE=ghcr.io/lantabura/plane-$i:$1-lb.$2"; done; }
count() { dc exec -T plane-db psql -U plane -d plane -Atc 'select count(*) from django_migrations'; }
dc down -v
use $BASE $M; dc up -d && docker wait "$(dc ps -aq seed)"; count      # sign in
use $TAG $N;  dc up -d && dc logs --no-color migrator | tail -3; count   # "No migrations to apply"; add a work item
use $BASE $M; dc up -d; count          # same count, the work item is there, the session still works
use $TAG $N                            # for the steps after this
```

Any other result means that a rollback needs the dump: say so in the report and in the deploy question.

## 4. Acceptance

```bash
WEB_IMAGE=... PROXY_IMAGE=... REALTIME_IMAGE=... lantabura/acceptance/fresh-run.sh   # both browsers, all scripts
```

It starts one fresh stack per browser (ports 8091 and 8092), runs Chromium and Firefox in parallel and removes the
stacks (`KEEP=1` keeps them). Start, stop or remove no other Docker stack while it runs: a network change on the machine
fails requests in the browser (`ERR_NETWORK_CHANGED`). On a stack that is already up:
`BASE_URL=$LB_URL lantabura/acceptance/run.sh both`.

`lantabura/acceptance/README.md` has the details (browsers, flags, noise filters). Every `FAIL` is a stop, after
one repeat of that script to rule out a flake (run it alone: `BROWSER=firefox BASE_URL=... node smoke.mjs`, or one
check with `ONLY=<id>`). A pass on the repeat counts as a flake: write both runs in the report. Seen once each, both in
Firefox and both passed on the repeat; keep them out of the noise filters:

- `smoke.mjs` `guest`, "errors: 1 Failed to fetch widgets" (a home-widgets request aborted while the page changes);
- `r7-comment.mjs` `M1`, "Error in uploading page asset" (one image of a 13-file drop got no answer; cause unknown).

A test that fails because upstream now refuses its input (`r6-drop` once sent zero bytes as a text file) is a stop too:
compare the refusal with what the user agreed on, then correct the input, never the expectation.

Then go through the **manual** rows of
`lantabura/acceptance/CRITERIA.md` that apply (mouse drag, typing while a remote save arrives, stopping
`realtime`, two sessions of one user). If you cannot do a manual check yourself, list it as "not done: needs a
person" in the report; do not mark it passed. What you can do without a browser: row 8 half (`dc stop realtime`;
`curl -s -o /dev/null -w '%{http_code}' $LB_URL/` and `$LB_URL/api/instances/` still answer 200, `/realtime/health`
answers 502; `dc start realtime`; health `ok` after a few seconds) and the `profiles.language` column of
`lantabura/sql/set-language-id.sql` (`dc exec -T plane-db psql -U plane -d plane -c "\d profiles"`). Report them as
"half done: server side only"; the browser catch-up stays "needs a person".

Stop the stack when done: `dc down -v` (and the dump deletion above).

**A claim about old and new behaviour** ("the old release accepted this file, the new one refuses it") goes to the user
only after you ran the case on both releases. Reading the code has given a wrong answer before.

**The user's trial.** Offer the user a stack of their own (another project name and port, started before the acceptance
run). When code changes after their trial, build again, run the full acceptance again, and tell them what changed since they
tried it.

## 5. Report

Fill `lantabura/upgrades/<tag>.md` from `report-template.md` with the results above, the lessons included (SKILL.md
section 7), and commit it.
