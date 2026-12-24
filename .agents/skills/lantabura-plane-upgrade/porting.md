# Porting mode

Use when the user chose porting (or the signals in SKILL.md section 2 point to it). The fork's changes are
re-applied on top of a clean upstream tag instead of merged. Do this in two parts, with a decision in between.

## Part 1: feasibility report (no porting yet)

Cut the branch from the **new upstream tag** and bring the fork's own directories along; this also makes
the checks runnable against the new code:

```bash
git switch -c lantabura/$TAG-realtime $TAG
git checkout $OLD_BRANCH -- apps/realtime apps/web/lantabura packages/services/src/file/lantabura lantabura LANTABURA.md \
  .github/workflows/lantabura-tests.yml .agents/skills/lantabura-plane-upgrade .claude/skills/lantabura-plane-upgrade
```

The list is `fork_owned` in `lantabura/upstream-touchpoints.yml`; when they differ, the manifest is right.

Do **not** commit the touchpoint edits yet. Collect, for `lantabura/upgrades/$TAG.md` (section "Feasibility"):

1. **Touchpoint status**, every entry of `lantabura/upstream-touchpoints.yml` as _still fits_, _changed_ or _gone_:
   for the file, `git diff $BASE..$TAG -- <file>`; read its `assumes` and check each name still exists in the
   new tag (`git grep -n <name> $TAG -- <file>`). A _changed_ touchpoint says what changed and how big the
   re-application is; a _gone_ one names the closest equivalent upstream now has (or "none").
   `bun run lantabura/checks/touchpoints.ts --upstream-diff $BASE..$TAG` gives the first overview, and its
   `dependencies` section the upstream files the fork only reads.
2. **Changed tables and columns:** `bun run lantabura/checks/grants.ts` on this branch (it reads the new
   models); `git diff $BASE..$TAG -- apps/api/plane/db/models`; and `topics.ts` for new or changed activity fields.
3. **Upstream features that overlap the fork's** (SKILL.md section 6), with the evidence.
4. **New database migrations:** the migrations diff (SKILL.md section 2), and whether any touches a table the fork reads.
5. **Effort per feature**: R1 (realtime: server + frontend + touchpoints), R-ID (locale values, default language),
   R2 (entity sync), infra (Caddy, images, compose). Say small / medium / large and why, in units the user can use
   (files to re-apply, tests to rewrite), not hours.
6. **Recommendation** with the reason, and what _postpone_ and _stay_ mean concretely.

Commit only `lantabura/upgrades/$TAG.md`, and the lessons (SKILL.md section 7), on the branch. Tell the user and ask:

- **Continue**: do part 2.
- **Postpone**: stop; the report stays on its branch. Say when to look again (next patch release).
- **Stay on the old version**: the fork keeps `$BASE`. Offer a **security-patch-only** path: watch for patch
  releases of the old minor, and cherry-pick or merge only those (merge mode against the patch tag).

Wait for the answer. Do not start part 2 on your own.

## Part 2: port, feature by feature

Release in stages, **R1 first**: finish, verify and report each stage before the next. Each stage has its own
release number: it continues from the last release of the old version (`lb.8`, then `<tag>-lb.9`, `<tag>-lb.10`, and so on).

1. **Base.** The branch from Part 1 already has the fork's own directories and the pointers. Update the
   versions (merge.md section 5). Re-apply the non-code touchpoints: `.gitignore` (`!lantabura/scripts/`),
   `AGENTS.md` (section "Lantabura fork"), `apps/web/package.json` (`test` script, `vitest`
   devDependency), `apps/web/vitest.config.ts`, then `pnpm install --lockfile-only`.
2. **Re-apply each touchpoint of the stage.** For an entry:
   - see the fork's edit: `git diff $BASE..$OLD_BRANCH -- <file>`;
   - read the new upstream file around the same place; apply the equivalent edit with a `lantabura:` comment.
     If the file or component was renamed, split or removed, find the equivalent (`git log --follow`, search for
     the names in `assumes`) and **record the mapping** (old path/name -> new path/name) in the report and in
     the manifest (`file`, `assumes`); if there is no equivalent, stop and ask;
   - update `markers` in the manifest in the same commit;
   - `git apply --3way` of the old diff is a fine first try, never trust it unread.
3. **Locales.** Per file of `packages/i18n/src/locales/id/`:
   `git show $OLD_BRANCH:<path> > /tmp/ours.json; git show $BASE:<path> > /tmp/base.json; git show $TAG:<path> > /tmp/theirs.json; git merge-file /tmp/ours.json /tmp/base.json /tmp/theirs.json`
   then resolve conflict markers in favour of the fork's wording, copy the result over the file, and translate what
   is new (merge.md section 4). Add the `lantabura.realtime` object to every locale's `common.json`
   (`git diff $BASE..$OLD_BRANCH -- packages/i18n/src/locales/en` shows it).
4. **Adapt the fork's code** (`apps/web/lantabura/`, `apps/realtime/`) to the new stores, components, columns,
   activity fields. Run `bun test` in `apps/realtime`, `pnpm --filter=web test`, `pnpm check:types` as you go.
5. **Re-verify the stage with its acceptance criteria** (`lantabura/acceptance/CRITERIA.md`): R1 section for
   stage R1, then R-ID (`rid.mjs`), then R2 (`r2.mjs`). A criterion that now fails because upstream behaves
   differently is a stop: report it, do not bend the criterion.
6. **After the last stage:** merge.md sections 3 to 7 apply unchanged (checks, versions, build) and verify.md in full.

The old branch (`$OLD_BRANCH`) and its tags stay as they are, for rollback and for reading the original edits.
