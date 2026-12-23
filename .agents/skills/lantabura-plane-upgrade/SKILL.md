---
name: lantabura-plane-upgrade
description: Upgrade the Lantabura fork of Plane (this repository) to a newer upstream makeplane/plane release. Chooses merge or porting, runs the fork's checks, tests, migrations and acceptance scripts, writes the upgrade report, and deploys only with explicit permission. Use when the user asks to upgrade, update, bump or rebase the fork to a new Plane version or tag, asks whether a new Plane release is ready for the fork, or wants a dry run of an upgrade.
user_invocable: true
---

# Upgrade the Lantabura fork to a newer Plane

This repository is Plane `v<base>` plus the fork's changes: realtime sync (R1, `apps/realtime`,
`apps/web/lantabura`), Indonesian (R-ID), project entities (R2), infra. This skill moves it to a newer
upstream tag. It uses plain shell commands only, so any coding agent can follow it. Paths are relative to the
repository root. `bun` is Bun 1.4.5 (`mise x bun@1.4.5 -- bun ...` when it is not on `PATH`; a bare mise shim may
fail with "No version is set", then put `~/.local/share/mise/installs/bun/1.4.5/bin` on `PATH`). `pnpm` is the version
of `packageManager` in `package.json`: when `pnpm` is missing, run `corepack enable pnpm` (add
`--install-directory ~/.local/bin` without root). Also needed: `git` >= 2.38, `docker` with compose and buildx,
Node 22 for the acceptance scripts (`npm ci` in `lantabura/acceptance`).

Read the file for the current step when you reach it (same folder):
[merge.md](merge.md), [porting.md](porting.md), [verify.md](verify.md), [deploy.md](deploy.md), and
[report-template.md](report-template.md). Background: `LANTABURA.md`, `lantabura/SPEC.md`,
`lantabura/upstream-touchpoints.yml` (every edit to an upstream file), `lantabura/checks/README.md`,
`lantabura/acceptance/CRITERIA.md`.

## Rules that always apply

- **Language:** reply in the language the user writes in. Code, commits and files stay English.
- **Local is free.** Without asking: branches, commits, local image builds, the local stack, Playwright,
  restoring a production dump into the local stack (the user must have put the dump on this machine).
- **Servers and pushes need permission, per step.** Ask before: pushing anything to `origin` or another remote,
  pushing images to a registry, downloading a production dump, and every action on staging or production
  (ssh, Coolify, docker on the server). An earlier "go ahead with the upgrade" is not that permission, and
  permission for one step does not cover the next. Never touch a server on your own initiative.
- **The fork rule holds:** new code lives in `apps/realtime/`, `apps/web/lantabura/`, `lantabura/`. Every edit to
  an upstream file is small, carries a `lantabura:` comment, and is listed in
  `lantabura/upstream-touchpoints.yml` (update the manifest in the same commit). Locale JSON cannot hold
  comments. New `.ts`, `.tsx`, `.py` files need the copyright header of `COPYRIGHT.txt`.
- **Stop rules:** a conflict outside the touchpoints, a missing column, a failing migration, a failing check,
  test or acceptance criterion, or anything you did not expect: **stop, say exactly what happened, and ask.**
  Never work around it silently, never weaken a check or a criterion to get green.
- Commit as you go on the upgrade branch (conventional style, scope `lantabura`, for example
  `chore(lantabura): upgrade to v1.5.2`). Never merge into another branch. Never rewrite the old fork branch;
  it stays for rollback.

## 1. Pre-flight (read-only)

Find the target and the signals. The only changes before the opening are the `upstream` remote and the
fetched tags.

```bash
git status --short                       # must be clean; if not, stop and ask
OLD_BRANCH=$(git branch --show-current)  # must be the fork branch to upgrade from (a `lantabura/v<base>-realtime` line, or
                                         # a branch cut from it); on any other branch stop and ask which one it is
BASE=$(sed -n 's/^PLANE_VERSION="\(.*\)"/\1/p' lantabura/scripts/build-images.sh)    # upstream tag the fork is on
git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/makeplane/plane.git
git fetch upstream --tags
git tag --list 'v*' --sort=-v:refname | head -15
(cd lantabura/acceptance && npm ci --no-audit --no-fund && node browsers.mjs)   # Playwright can start both browsers
```

**Browsers.** Check them here, not at the end. `browsers.mjs` prints `ok` or `MISSING` per browser.

- Missing, and it installs without root: install it yourself with the pinned version,
  `cd lantabura/acceptance && npx playwright@1.56.1 install chromium firefox` (never a bare `npx playwright install`:
  another version downloads another revision), run `node browsers.mjs` again, and tell the user in the opening
  that you installed them.
- It needs root (`install-deps`, system libraries) or there is no internet: stop and ask the user to install them,
  or for permission to use `sudo`.
- The user chooses to go on without a browser: acceptance is "not done" in the report, and the upgrade is
  **not ready to deploy** until it has run.

`TAG` is the target the user named, or, when they did not name one, the newest tag that the policy below
allows (propose it, do not assume it). Read the release notes of every release between `BASE` and `TAG` at
`https://github.com/makeplane/plane/releases` (a security fix is called out there or in a GitHub security advisory).

**Policy: which release to take**

- **Minor** (`v1.6.x`): only after its first patch release (take `v1.6.1`, not `v1.6.0`).
- **Security release:** immediately, whatever its number.
- **Major** (`v2.x`): only after its second patch release, and only after a feasibility report (porting.md).
- **Release candidates and pre-releases** (`-rc`, `-beta`, `-dev`): never deployed. They may be dry-run locally
  when the user asks; the report says "dry run, not deployable".
- A target that breaks the policy: say so and continue only if the user explicitly overrides it.

Then compute the signals for the mode (next section) and give the opening.

## 2. Mode signals (you propose, the user decides)

```bash
bun run lantabura/checks/touchpoints.ts --upstream-diff $BASE..$TAG --dry-merge   # % touchpoints conflicting or gone
git diff --stat $BASE..$TAG -- apps/api/plane/db/models apps/api/plane/db/mixins.py
git diff --stat $BASE..$TAG -- apps/web/store/issue apps/web/components/issues/issue-layouts apps/web/components/gantt-chart
git diff --name-only $BASE..$TAG -- apps/api/plane/db/migrations
```

Propose **porting** when any of these holds, otherwise **merge**:

1. The major version changes.
2. More than 30 % of the manifest touchpoints conflict or vanish (`touchpoints.ts --upstream-diff`, "Porting signal").
3. A table or column in `apps/realtime/sql/grants.sql` changes: a trial merge makes `lantabura/checks/grants.ts` fail,
   or the model diff above touches those tables.
4. The MobX stores or board layout components the frontend relies on are rewritten (the `dependencies` of the
   manifest that `touchpoints.ts` lists as changed, `store/issue/helpers/base-issues.store.ts`, the kanban, list,
   calendar, gantt and spreadsheet layouts). Judge by reading the diff, not by line counts alone.

A **trial merge** on a throwaway branch shows signals 3 and 4 without risk:
`git switch -c lantabura/trial-$TAG && git merge --no-commit --no-ff $TAG`, run `grants.ts` / `touchpoints.ts`,
then `git merge --abort`, `git switch $OLD_BRANCH`, `git branch -D lantabura/trial-$TAG`.

Say which signals fired and with which numbers. The user may choose the other mode; follow them.

## 3. Opening (every invocation, before any other work)

Pre-flight and signals are all you do before this. Tell the user, in their language, and then **wait for the answer**
before building or changing anything:

1. **Who runs this:** the provider and the model you are (for example "Claude, model X").
2. **Token rule:** at most 2 subagents at the same time. Ask which model to use for subagents on this provider
   (on Claude, for example, Sonnet 5.5 at high effort). If your tool has no subagents, say you will work
   serially. Subagents get one bounded job (translate a locale file, port one feature, read release notes);
   decisions and every stop rule stay with you.
3. **The plan:** target tag, the proposed mode with the numbers behind it, and the gates ahead: the user decides
   mode, overlap with upstream features, deploy; permission is needed to download a dump, push, and touch a server.
4. **No server is touched without the user's permission.**

## 4. Do the upgrade

After the user answered the opening and chose the mode:

- **Merge** -> [merge.md](merge.md).
- **Porting** -> [porting.md](porting.md): first a **feasibility report**; the user then picks _continue_,
  _postpone_, or _stay on the old version_ (security patches of the old minor only). Do not port before that choice.

## 5. Verify

[verify.md](verify.md) lists the commands. In short, all of these must pass, on the upgrade branch:

- the five fork checks (`touchpoints`, `grants`, `topics`, `locales`, `branding`) and `bun test lantabura/checks`;
- `pnpm check`, `bun test` in `apps/realtime`, `pnpm --filter=web test`, `pnpm --filter=@plane/i18n sync:check`;
- new English keys translated to Indonesian (`.claude/skills/translate/SKILL.md`, path given explicitly
  because your tool may not load it, plus the fork's rules in `lantabura/R-ID.md`);
- the new version's database migrations on the local stack, ideally over a restored production dump;
- `lantabura/acceptance` on Chromium and on Firefox against the local stack of the new version.

A `topics.ts` warning is a judgement call: read it, decide, and put the decision in the report.

**New commercial interface.** The fork hides everything Plane shows for its own business (prices, upgrades, sales,
GitHub star, forum, changelog; `lantabura/ui-ux/FEEDBACK-3.md`). After the upgrade, look for new ones: run
`branding.ts`, read the release notes, and walk through the sidebar, the top bar, the "?" menu, the settings, the
command palette and the sign-in page on the local stack. Hide what you find the same way
(`apps/web/lantabura/branding/`), and extend the check. Never just raise the baseline `lantabura/checks/branding.yml`
to get green: an entry is only right for what a user cannot reach or what is kept on purpose.

**Release note.** `build-images.sh <N>` refuses to build unless the note for `lb.<N>` is the first one in
`apps/web/lantabura/release-notes/notes.ts`. Draft it before the first image build (RUNBOOK A.2).
**Numbering never restarts.** After `v1.5.1-lb.8` the next release is `lb.9`, on whatever Plane version (`<tag>-lb.9`):
the notes, the unread dot and the build gate need every number once, newest first. `<N>` in this skill is that next number.

## 6. Overlap with upstream features

Upstream may now ship what the fork added (live updates, an Indonesian locale, project-entity refresh, ...).
Look for it in the release notes and in `git log --oneline $BASE..$TAG` (words such as realtime, websocket,
sse, live, sync, language, locale, Indonesian). For each overlapping feature, compare upstream with the fork
against the fork's acceptance criteria (`lantabura/acceptance/CRITERIA.md`: <= 3 s, a description being typed is
never overwritten, highlight, no flicker, ...) and tell the user what you found. Then ask, **per feature**:
_use upstream_, _keep the fork's_, or _combine_. This needs an **explicit answer**. Until it comes, keep the
fork's version and do not remove any fork code.

## 7. Report

Every run, including a stopped one or a dry run, writes `lantabura/upgrades/<tag>.md` from
[report-template.md](report-template.md) and commits it on the upgrade branch. Keep it factual: commands run,
results, what you decided and why, what waits for the user. Show the user the "Open questions" first.

## 8. Deploy (only after explicit permission)

Never deploy on your own. When everything above is green and reported, ask whether to deploy. Before you ask,
explain: **a new upstream version runs database migrations; switching image tags back does not undo them, so a
rollback across versions means restoring the dump taken before the deploy.** Then follow
[deploy.md](deploy.md) and `lantabura/deploy/RUNBOOK.md`, asking for permission at each server step. Release
candidates are never deployed. Pushing the branch or the images is a separate permission.
