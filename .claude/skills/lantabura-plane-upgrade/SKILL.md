---
name: lantabura-plane-upgrade
description: Upgrade the Lantabura fork of Plane (this repository) to a newer upstream makeplane/plane release. Chooses merge or porting, runs the fork's checks, tests, migrations and acceptance scripts, writes the upgrade report, and deploys only with explicit permission. Use when the user asks to upgrade, update, bump or rebase the fork to a new Plane version or tag, asks whether a new Plane release is ready for the fork, or wants a dry run of an upgrade.
user_invocable: true
---

This skill lives in `.agents/skills/lantabura-plane-upgrade/SKILL.md`, shared by every coding agent.
Read that file now and follow it exactly, together with the files next to it (`merge.md`, `porting.md`,
`verify.md`, `deploy.md`, `report-template.md`). Do not work from memory of an older version of it.
