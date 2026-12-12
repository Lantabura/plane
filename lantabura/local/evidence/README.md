# R2 web evidence (local stack, `v1.5.1-lb.2` web before, this branch after)

Two Chromium sessions, A (admin) and B (member). B's board is a kanban grouped by state.
A creates the state "QA" and moves "Test work item 07" into it.

| File                      | What it shows                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `before-B-live.png`       | `lb.2`, 12 s after A's change: no QA column, and the card is gone (Backlog 6 -> 5, total still 40) |
| `before-B-reload.png`     | `lb.2` after a reload: the QA column exists and holds the card                                     |
| `after-1-new-state-B.png` | this branch, ~1.5 s after A's change, no reload: QA column with the card                           |
| `smoke-gantt-B.png`       | this branch, Gantt layout: the remote change is outlined on the bar and in the sidebar row (RT-1)  |
