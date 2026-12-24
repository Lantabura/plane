# Merge mode

Use when the user chose merge. The fork stays a branch of its own history; the upstream tag is merged into a
new branch cut from the current fork branch. Define the names first (`$OLD_BRANCH`, `$BASE`, `$TAG` from SKILL.md):

```bash
git switch -c lantabura/$TAG-realtime $OLD_BRANCH      # new branch; $OLD_BRANCH stays untouched for rollback
git merge --no-ff --no-commit $TAG                      # the tag fetched from `upstream`
git diff --name-only --diff-filter=U                    # conflicted files, empty when the merge is clean
```

## 1. Conflicts

Resolve a conflict **only** in a file that has an entry in `lantabura/upstream-touchpoints.yml`
(`bun run lantabura/checks/touchpoints.ts --upstream-diff $BASE..$TAG --dry-merge` showed them in advance). A
conflict anywhere else: **stop and ask** (stop rule), listing the files.

For a touchpoint: read its `assumes` and `purpose` in the manifest, take upstream's new code, and re-apply the
fork's small edit on top of it, keeping the `lantabura:` comment. Do not "improve" the upstream code around it.
Write each resolution down for the report (file, what upstream changed, how you re-applied the edit).

Special cases:

- **`packages/i18n/src/locales/id/*.json`** (the fork rewrote values, never keys): keep the fork's value where
  both sides changed a key; take upstream's for keys the fork never touched and for new keys. New or changed
  English text needs a new Indonesian value (step 4). The new `lantabura.realtime` object stays last in every
  `common.json`.
- **`pnpm-lock.yaml`:** when it merges without a conflict, keep the result: `pnpm install --frozen-lockfile` passing
  is the test (step 2 of `verify.md`). When it conflicts, take upstream's file (`git checkout --theirs pnpm-lock.yaml`), then
  `pnpm install --lockfile-only`; the `vitest` entry of `apps/web` comes back from `apps/web/package.json`.
  `pnpm install --frozen-lockfile` must pass afterwards.
- **`apps/web/package.json`:** keep the `test` script and the `vitest` devDependency; take everything else from upstream.
- **`apps/proxy/Caddyfile.ce`, `apps/web/caddy/Caddyfile`:** compare with upstream's version of the new tag,
  re-apply the fork's blocks (see `assumes`), and run `caddy validate` through the proxy image build (step 6).
  Also compare with `lantabura/reference/*.live` (what production runs today) and say if upstream changed
  something the production files do not have.
- **`.gitignore`:** keep the `!lantabura/scripts/` line.
- **`AGENTS.md`:** keep the section "Lantabura fork" and its marker.

When nothing conflicts, the merge can still break a touchpoint silently (an upstream rename changes what the
fork's code calls). Step 2 finds those.

Finish the merge: `git add -A && git commit` (message `merge: upstream $TAG into the Lantabura fork`). After a conflict
the pre-commit hook lints every file of the merge, upstream's too, and denies warnings. The hook
stays on. For a warning in upstream's own code, add a file-level `oxlint-disable` of the named rule with a `lantabura:`
comment and its own manifest entry ("Lint exception only"), and list it in the report (the user's standing approval,
2026-12-24). A warning in the fork's code is fixed; any other refusal is a stop.

## 2. Re-check the touchpoints and dependencies

```bash
bun run lantabura/checks/touchpoints.ts
```

A failure names the file and what is missing: a marker count that changed (update `markers` in the manifest, in
the same commit), an entry whose file moved (find the new path, update `file`, say so in the report), a
dependency file or symbol that upstream renamed or removed (find the replacement, fix the fork code in
`apps/web/lantabura/`, update the manifest). Also read the diff of every touchpoint's `assumes`: the check
cannot see a changed prop or hook signature, `pnpm check:types` and the tests do.

## 3. Realtime server against the new schema

```bash
bun run lantabura/checks/grants.ts       # a missing column here means "stop and ask" (stop rule)
bun run lantabura/checks/topics.ts       # warnings: decide per field, record the decision
(cd apps/realtime && bun test)
```

A new `issue_activities.field` that falls back to `props + activity` is acceptable only when the UI refreshes
what the change touches; otherwise add the field to `FIELD_TOPICS` in `apps/realtime/src/topics.ts` (with a
test in `apps/realtime/tests/topics.test.ts`). New or changed upstream tables for entities the fork follows
(states, labels, cycles, modules, views, estimates, members, projects, pages) need the same care in
`apps/realtime/src/` and `sql/grants.sql`; grants apply to production too (see deploy.md).

## 4. Locales

```bash
bun run lantabura/checks/locales.ts
pnpm --filter=@plane/i18n sync:check
```

For each missing Indonesian key, translate the English text by following **`.claude/skills/translate/SKILL.md`**
(read it in full: placeholders, ICU plurals, tags, punctuation) and the fork's override in `lantabura/R-ID.md`:
"kamu" instead of "Anda"; keep in English: work item, sub-work item, cycle, module, backlog, intake, epic,
estimate, label, wiki, page(s), view(s), workspace, project, sticky; Assignee = Penanggung jawab, Due date =
Tenggat, State = Status. Upstream's own `id` text for new keys may use the old terms ("Anda", "Penerima tugas",
"Negara"): rewrite those too. The locale check and `sync:check` pass afterwards. A subagent may translate a
namespace file; you review it.

When upstream changed no file under `packages/i18n` (`git diff --stat $BASE..$TAG -- packages/i18n` is empty),
there is nothing to translate: say so in the report. `locales.ts` always prints two warnings,
`project.members_import.summary.message.success` and `workspace.members_import.summary.message.success`: English has
`{count} member{plural}`, Indonesian has no plural suffix on purpose (R-ID). Accept exactly these two; any other
warning is new and needs a decision.

## 5. Versions and release number

Release numbering continues with the new tag: `<tag>-lb.<N>`, `<N>` one above the last release. The version is the
**tag's**: upstream's `package.json` can lag behind it (tag `v1.5.3` says `1.5.2`). Find every place of the old version and update it:

```bash
grep -rnF "${BASE#v}" lantabura LANTABURA.md AGENTS.md .github apps/web/lantabura apps/realtime --exclude-dir=node_modules |
  grep -v '^lantabura/upgrades/'
```

At least: `PLANE_VERSION` in `lantabura/scripts/build-images.sh` and in
`apps/web/lantabura/release-notes/plane-version.ts` (the number users see; a unit test compares the two), `ARG PLANE_VERSION` in
`lantabura/docker/proxy.Dockerfile`, the `PLANE_VERSION:-` defaults and the three `lb` image defaults in
`lantabura/local/docker-compose.yml`, the three `ghcr.io/lantabura/plane-*:<tag>-lb.<N>` images in
`lantabura/deploy/compose.yml`, and the version text in `LANTABURA.md` (lines about the current version and the
image tags), `AGENTS.md` and `lantabura/local/README.md`; the branch name in `lantabura/deploy/RUNBOOK.md`. Do not change the old branch or old tags. Edit the deploy compose
**file** only; deploying it is a server step.

Leave alone what the grep also finds but describes history or an example: `lantabura/SPEC.md`, `lantabura/STATUS.md`
(it changes with the deploy), notes in `upstream-touchpoints.yml`,
`lantabura/deploy/first-deploy-lb1.md` and `compose.diff` (they describe releases that exist), the example tags in
`lantabura/deploy/RUNBOOK.md`,
`lantabura/local/evidence/`, `lantabura/acceptance/CRITERIA.md` (`v<base>-lb.3` names a feature release),
`lantabura/checks/README.md` and the usage comment in `touchpoints.ts` (examples). For a release candidate the
deploy compose still gets the new tag (it is only a file on the branch); the report says "dry run, not deployable",
and nobody pulls it. Commit the bump (`chore(lantabura): version bump to <tag>-lb.<N>`) before the build:
`build-images.sh --push` refuses a dirty tree, and the image label records the commit.

## 6. Build, then verify

```bash
lantabura/scripts/build-images.sh <N>      # local only: builds web, proxy, realtime as <tag>-lb.<N> (no --push)
```

`--push` is a registry action: not without permission. A failing build is a stop. The proxy build runs
`caddy validate` on the Caddyfile. Then continue with `verify.md`: install, `pnpm check`, tests, migrations,
acceptance. Commit fixes as you go; keep the branch buildable.

## 7. Done when

The merge is committed, every check, test, migration and acceptance item of `verify.md` passed (or a stop was
reported), the overlap question (SKILL.md section 6) is answered or the fork's version was kept, and
`lantabura/upgrades/<tag>.md` is committed with its lessons (SKILL.md section 7). Nothing is pushed or deployed until the user says so.
