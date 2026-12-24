# Upgrade reports

One file per upgrade run, named after the target upstream tag: `lantabura/upgrades/<tag>.md`
(for example `v1.5.2.md`). The upgrade skill writes it from
[`.agents/skills/lantabura-plane-upgrade/report-template.md`](../../.agents/skills/lantabura-plane-upgrade/report-template.md)
and commits it on the upgrade branch (`lantabura/<tag>-realtime`), also when a run stops early or is a dry run.
A feasibility report for a port is the "Mode" section of the same file.

**Lessons.** Every report ends with a section "Lessons": what happened, its impact and cause, what to do next time, and its
status. The skill reads all of them before the opening of the next upgrade (SKILL.md section 1), and a run is over only
when the section is filled and the general lessons are in the skill (section 7). `v1.5.2-rc1.md` is older: its lessons are
under "Skill gaps found".

| Report                           | What                                              | Result                           |
| -------------------------------- | ------------------------------------------------- | -------------------------------- |
| [`v1.5.2-rc1.md`](v1.5.2-rc1.md) | Dry run of the skill, 2026-12-12                  | green, never pushed or deployed  |
| [`v1.5.3.md`](v1.5.3.md)         | `v1.5.1-lb.8` to `v1.5.3-lb.9`, merge, 2026-12-24 | live on staging since 2026-12-24 |
