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
pnpm check                         # format, lint, types of the whole repo; slow
```

`lantabura/checks/README.md` says what each check means. New `.ts`/`.tsx`/`.py` files need the copyright header
(`COPYRIGHT_CHECK.md`). `pnpm fix:format` may reformat upstream files: run it on the files you touched
(`pnpm exec oxfmt <files>`), never on the whole repo.

## 2. Local stack of the new version

Build the images (`lantabura/scripts/build-images.sh <N>`, local only), then start the stack on its own project
name and port, so it never clashes with another stack:

```bash
export PLANE_VERSION=$TAG LB_PORT=8091 LB_URL=http://localhost:8091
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

## 3. Migrations

The new version runs its migrations when `migrator` starts. Test them twice if you can.

**A. Fresh database** (always): `dc up -d` and watch it come up.

```bash
dc up -d && dc logs --no-color migrator | tail -20
dc exec api python manage.py showmigrations 2>/dev/null | grep -c '\[ \]'    # must print 0
dc logs db-grants | tail -5                                                   # grants.sql applied without error
curl -s localhost:8091/realtime/health                                        # {"ok":true,...}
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
migrations: `git diff --name-status $BASE..$TAG -- apps/api/plane/db/migrations apps/api/migrations_lockfile.txt`,
and what they change in a table the fork reads (`apps/realtime/sql/grants.sql`).

**When the dump work is finished, delete it:** `dc down -v`, then remove the dump file(s) and any copy you made
(`shred -u` or `rm`), and check `ls ~/lantabura-dump`. Write the deletion in the report (what, where, when). The
dump never goes into git, an image or a log.

## 4. Acceptance

```bash
WEB_IMAGE=... PROXY_IMAGE=... REALTIME_IMAGE=... lantabura/acceptance/fresh-run.sh   # both browsers, all scripts
```

It starts one fresh stack per browser (ports 8091 and 8092), runs Chromium and Firefox in parallel and removes the
stacks (`KEEP=1` keeps them). On a stack that is already up: `BASE_URL=http://localhost:8091 ./run.sh both`.

`lantabura/acceptance/README.md` has the details (browsers, flags, noise filters). Every `FAIL` is a stop, after
one repeat of that script to rule out a flake (run it alone: `BROWSER=firefox BASE_URL=... node smoke.mjs`, or one
check with `ONLY=<id>`). A pass on the repeat counts as a flake: write both runs in the report. Seen once: Firefox,
`smoke.mjs` `guest`, "errors: 1 Failed to fetch widgets" (a home-widgets request aborted while the page changes;
passed on the repeat). Do not add it to the noise filters. Then go through the **manual** rows of
`lantabura/acceptance/CRITERIA.md` that apply (mouse drag, typing while a remote save arrives, stopping
`realtime`, two sessions of one user). If you cannot do a manual check yourself, list it as "not done: needs a
person" in the report; do not mark it passed. What you can do without a browser: row 8 half (`dc stop realtime`;
`curl -s -o /dev/null -w '%{http_code}' $LB_URL/` and `$LB_URL/api/instances/` still answer 200, `/realtime/health`
answers 502; `dc start realtime`; health `ok` after a few seconds) and the `profiles.language` column of
`lantabura/sql/set-language-id.sql` (`dc exec -T plane-db psql -U plane -d plane -c "\d profiles"`). Report them as
"half done: server side only"; the browser catch-up stays "needs a person".

The CI workflow `.github/workflows/lantabura-tests.yml` runs a subset of section 1 (`bun test` in `apps/realtime`,
the five checks plus `bun test lantabura/checks`, `pnpm --filter=web test`). Running section 1 covers it; say so in the
report instead of running the steps twice.

Stop the stack when done: `dc down -v` (and the dump deletion above).

## 5. Report

Fill `lantabura/upgrades/<tag>.md` from `report-template.md` with the results above and commit it.
