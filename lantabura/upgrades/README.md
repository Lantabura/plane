# Upgrade reports

One file per upgrade run, named after the target upstream tag: `lantabura/upgrades/<tag>.md`
(for example `v1.5.2.md`). The upgrade skill writes it from
[`.agents/skills/lantabura-plane-upgrade/report-template.md`](../../.agents/skills/lantabura-plane-upgrade/report-template.md)
and commits it on the upgrade branch (`lantabura/<tag>-realtime`), also when a run stops early or is a dry run.
A feasibility report for a port is the "Mode" section of the same file.
