# Upgrade report: <tag>

Copy this file to `lantabura/upgrades/<tag>.md`, fill every section (write "none" or "not done" rather than
deleting one), and commit it on the upgrade branch. Facts only: commands, results, decisions.

- **Run by:** <provider and model>, subagents: <none | which model, how many>
- **Date:** <YYYY-MM-DD>
- **From:** `<BASE>` on branch `<OLD_BRANCH>` (commit `<sha>`)
- **To:** `<tag>` (commit `<sha>`), branch `lantabura/<tag>-realtime`, release `<tag>-lb.<N>`
- **Policy:** <why this tag is allowed: first patch of the minor / security release / user override / dry run, not deployable>
- **Status:** <green, ready for the user's decision | stopped at <step>: <why> | dry run>

## Opening

The message given to the user before any work (SKILL.md section 3), and their answers: <text of the opening;
answers: provider/model, subagent model or serial, mode, and which permissions were given (default: none)>.

## Mode

- **Proposed:** merge | porting. **Chosen by the user:** <merge | porting | other>.
- **Signals:** major change: <yes/no>; touchpoints conflicting or gone: <n of m = x %>; grants tables/columns changed: <yes/no, which>;
  stores or layouts rewritten: <yes/no, which>.
- (porting) **Feasibility:** touchpoints still fit / changed / gone: <n / n / n>, per touchpoint in the table below;
  changed tables and columns; overlapping upstream features; new migrations; effort R1 / R-ID / R2 / infra: <...>;
  recommendation; **user's choice:** continue | postpone | stay on the old version.

## Conflicts and resolutions

| File | Touchpoint (feature) | What upstream changed | Resolution |
| ---- | -------------------- | --------------------- | ---------- |
|      |                      |                       |            |

Conflicts outside the touchpoints: <none | listed, and the user's answer>.
(porting) Mapping of renamed or moved touchpoints: <old -> new, or none>.
Manifest changes (`lantabura/upstream-touchpoints.yml`): <none | entries changed and why>.

## Checks

| Check                                  | Result | Notes (warnings and the decision taken)            |
| -------------------------------------- | ------ | -------------------------------------------------- |
| `touchpoints.ts`                       |        |                                                    |
| `grants.ts`                            |        |                                                    |
| `topics.ts`                            |        | (each warning: field, fallback accepted or mapped) |
| `locales.ts`                           |        |                                                    |
| `branding.ts`                          |        | (new commercial interface found, and how hidden)   |
| `bun test lantabura/checks`            |        |                                                    |
| `pnpm --filter=@plane/i18n sync:check` |        |                                                    |

New Indonesian keys translated: <n keys in n files, by whom>. Terms rewritten: <...>.

## Tests

| Command                                               | Result |
| ----------------------------------------------------- | ------ |
| `pnpm check`                                          |        |
| `cd apps/realtime && bun test`                        |        |
| `pnpm --filter=web test`                              |        |
| `lantabura/scripts/build-images.sh <N>` (local build) |        |

## Migrations

- **New migrations:** <list from `git diff --name-status $BASE..$TAG -- apps/api/plane/db/migrations`, or none>.
- **Touching tables the fork reads:** <none | which>.
- **Tested on:** <a restored production dump of <date> | a freshly seeded database only>. Result: <applied, `showmigrations` shows nothing pending | failed: ...>.
- **Dump deletion:** <not used | deleted `<path>` on <time>, `dc down -v` done, no copy left>.
- `/realtime/health` and `db-grants` on that database: <result>.

## Acceptance

| Script      | Chromium | Firefox |
| ----------- | -------- | ------- |
| `rid.mjs`   |          |         |
| `smoke.mjs` |          |         |
| `r2.mjs`    |          |         |

Failures and repeats: <none | which check, how often, what it was>.
Manual criteria (`lantabura/acceptance/CRITERIA.md`): <per row: done and result | not done: needs a person>.

## Overlap with upstream features

| Feature | What upstream now has | Compared against our criteria | User's answer (use upstream / keep fork / combine)   |
| ------- | --------------------- | ----------------------------- | ---------------------------------------------------- |
|         |                       |                               | <explicit answer, or "pending: fork's version kept"> |

## Deploy

**Status:** awaiting permission | not requested | done.
Steps still waiting for the user's permission: <push branch, push images, pull on server, dump, grants, swap compose + `APP_RELEASE`, restart, checks>.
Rollback across versions: restore the dump taken before the deploy (explained to the user: <yes>).
(after a deploy) Log: <dump file and size, mounts file, grants output, restart time, migrator result, post-deploy checks>.

## Open questions

1. <question for the user, first those that block the next step>
