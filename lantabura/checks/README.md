# Upgrade checks

Small [Bun](https://bun.sh) scripts that tell you whether the fork's assumptions about upstream Plane
still hold. No dependencies: they read files and call `git`. Run them from the repository root; each
exits `0` with one `OK ...` line, or `1` with a list of what is wrong.

```bash
bun run lantabura/checks/touchpoints.ts
bun run lantabura/checks/grants.ts
bun run lantabura/checks/topics.ts
bun run lantabura/checks/locales.ts
bun run lantabura/checks/branding.ts
bun test lantabura/checks          # the checks' own unit tests (fixtures in tests/fixtures)
```

Bun `1.4.5` (the version CI uses). With mise: `mise x bun@1.4.5 -- bun run lantabura/checks/grants.ts`.

They run in CI (`.github/workflows/lantabura-tests.yml`, job `checks`) on every `lantabura/**` branch and
are step 4 of the upgrade skill (`.agents/skills/lantabura-plane-upgrade/SKILL.md`).

## `touchpoints.ts`

The manifest [`lantabura/upstream-touchpoints.yml`](../upstream-touchpoints.yml) lists every upstream
file the fork edits (`touchpoints`), and every upstream file the fork's code only reads (`dependencies`).

Checks:

- every tracked or new file outside the fork's own paths (`fork_owned` in the manifest) that contains the
  text `lantabura:` has an entry, with the right number of **lines** containing it (`markers`);
- every entry matches at least one file (a rename or removal upstream shows up here);
- every dependency file exists and still mentions each of its `symbols` (word match).

After merging a new tag this tells you which touchpoint moved. When you **add or remove** a marker, change
the manifest in the same commit.

`--upstream-diff <old>..<new>` (for example `v1.5.1..v1.5.2`, after `git fetch upstream --tags`) answers
"how much of the fork is hit by this upstream release?" before merging:

```bash
bun run lantabura/checks/touchpoints.ts --upstream-diff v1.5.1..v1.5.2
bun run lantabura/checks/touchpoints.ts --upstream-diff v1.5.1..v1.5.2 --dry-merge
```

- It lists each entry as `ok`, `CHANGED`, `DELETED`, `RENAMED` (from `git diff --name-status -M`), and the
  dependency files that changed.
- It prints the share of touchpoints affected and `Porting signal (above 30 %): YES|no`. Entries marked
  `signal: false` (the locale files, which change in every release) are not counted.
- Without `--dry-merge`, "affected" means _changed upstream_. With it, the check runs
  `git merge-tree --write-tree HEAD <new>` (git >= 2.38, nothing is written to the work tree) and counts
  real _conflicts_, deletions and renames. It also warns about conflicts **outside** the manifest, where the
  skill says to stop and ask.

The percentage is a hint for the user's decision (merge or port), not the decision.

## `grants.ts`

`apps/realtime` reads Postgres with a column-level `GRANT SELECT` role. Every table and column in
`apps/realtime/sql/grants.sql` must exist in the Django models (`apps/api/plane/db/models/*.py` and
`mixins.py`), otherwise every poll fails and `/realtime/health` answers 503.

The script understands what Plane's models use: `db_table` (else Django's default `db_<model>`),
`ForeignKey`/`OneToOneField` `x` -> column `x_id` (or `db_column`), inherited fields from abstract bases
(`BaseModel`: `id`; `AuditModel`: `created_at`, `updated_at`, `created_by_id`, `updated_by_id`,
`deleted_at`; `ProjectBaseModel`: `project_id`, `workspace_id`), and skips `ManyToManyField`. A
whole-table `GRANT` (no column list) is an error. The migrations are not read: the models are what
`makemigrations` turns into the schema, and the migrations are tested on the local stack by the skill.

## `topics.ts`

`apps/realtime/src/topics.ts` maps each `issue_activities.field` to the UI topics to refresh. The script
reads `apps/api/plane/bgtasks/issue_activities_task.py`, resolves every `IssueActivity(field=..., verb=...)`
(literals, `"estimate_" + type` through `EstimateType`, relation types through
`utils/issue_relation_mapper.py` and `IssueRelationChoices`, a missing field as the NULL "created" row) and
compares them with the mapping.

**Errors** (exit 1): no write found or the mapping unreadable (parser out of date); the mapping names a
topic that is not in `type Topic` (`src/types.ts`); `activityTopics` started to use the verb (this check
only knows fields); the fallback for an unknown field is not `props + activity`.

**Warnings** (exit 0, or 1 with `--strict`): a field written upstream that is _unmapped_. The server falls
back to `props + activity`, so the card and the activity list still refresh, but a more specific topic
(comments, relations, reactions, ...) may be missing. That is a judgement call, so it is reported, not
failed: look at what the new field does, add it to `FIELD_TOPICS` or accept the fallback and say so in the
report. Also warned: a field expression the script cannot resolve, a mapped field upstream no longer
writes (harmless), and another file that creates `IssueActivity` rows. `--verbose` prints the full table
(field, topics, verbs).

The verb is listed in the output but the mapping ignores it by design (see the comment in `topics.ts`).

## `locales.ts`

Compares `packages/i18n/src/locales/en/*.json` with another locale (default `id`, `--locale xx`): missing
files, keys missing in the locale, keys only in the locale, and (as warnings) differing placeholders
(`{name}`, `{{name}}`, `<tag>`; ICU plural messages are skipped because their bodies differ between
languages). Missing or extra keys fail.

`pnpm --filter=@plane/i18n sync:check` does the key comparison for _all_ locales and also finds key
collisions between namespaces. It needs `pnpm install`, so this script is standalone (it only reads JSON)
and the skill runs both. Fix missing Indonesian keys with `.claude/skills/translate/SKILL.md` and the
fork's rules in `lantabura/R-ID.md` ("kamu", terms kept in English).

## `branding.ts`

Plane's own commercial and promotional interface stays hidden
([`FEEDBACK-3.md`](../ui-ux/FEEDBACK-3.md)). The check reads `apps/web` and `packages/*/src` (no tests, generated or
locale files, comments ignored) and compares them with the baseline [`branding.yml`](branding.yml).

**Errors:**

- _Importers:_ the files that import a commercial component (alias, relative, dynamic, or through a barrel file)
  differ from the baseline, or `apps/web` has a new file with a commercial name (`upgrade`, `billing`, `pro`, ...).
- _Links:_ a file mentions one of Plane's commercial, social or support addresses, or a constant for one, more
  often than the baseline says.
- _Dormant teasers:_ something upstream ships switched off could wake up (bulk operations banner, "Pro" badges,
  the AI menu, active cycles in the navigation, the marketing box).
- _Hides:_ one of the fork's hides is undone (billing, the two redirects, the empty components, the Forum and Report
  a bug commands, "Publish project", marketing consent, page metadata, the deactivate account text).
- A rule finds nothing where something must be: upstream moved or renamed it. Find the new place, hide it there,
  then update the rule in `lib/branding.ts`.

**Warning:** fewer links than the baseline. Lower the baseline, so they cannot come back unseen.

After an upgrade, **hide first**. Add a baseline entry only for something that a user cannot reach or that is kept on
purpose (documentation), and say which in its reason. The check does not see text inside images, wording in locale
files, or what the `@makeplane/propel` package renders: look at the pages too.

## Adding a check

One file per check in this folder, pure logic in `lib/`, tests in `tests/` with fixtures in
`tests/fixtures/`. Print one `OK <name>: ...` line on success; list every problem on failure. Add it to
the job `checks` of `.github/workflows/lantabura-tests.yml` and to the skill.
