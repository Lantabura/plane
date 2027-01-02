# Dicicle to Plane (paused)

Paused by the owner on 2027-01-02 in favour of UI/UX work. Only read so far; nothing was written to Dicicle or Plane.
Method: [`README.md`](README.md). The counts are from 2026-12-29 and the app is still in use, so count again.

## Source

An own Laravel app with MariaDB, a Coolify resource on our server, so there is no outside deadline and no API limit. Read it
with `SET SESSION TRANSACTION READ ONLY`.

| Space             | Cards | Check items | Comments | Time logs | Files |
| ----------------- | ----- | ----------- | -------- | --------- | ----- |
| Produksi          | 37    | 916         | 134      | 413       | 0     |
| Setting & Running | 6     | 0           | 8        | 19        | 0     |
| FABRIKASI         | 0     | 0           | 0        | 0         | 0     |

It is not a new division: it continues the project Produksi Mesin that came from Cicle. The daily reports there stop on
10 November and start in Dicicle on the same day. About 9 of the 37 machines already exist in Plane with older data, and at
least 5 of the 6 in Setting & Running are also in Produksi.

## Open decisions (recommendation first)

1. **Target:** merge into Produksi Mesin; a separate project would show 9 machines twice with different states.
2. **Time logs** (432 rows, about 621 hours): as far as known our Plane has no such feature. Ask the production team whether they
   still need it. The history can become one table in a comment per card. Most important question.
3. **Setting & Running:** merge into the same machines, the rest as new cards.
4. **FABRIKASI:** no empty project unless the team will use it.
5. **Odd data:** one checklist that seems filled three times, dates in the years 0001, 1111 and 2030. Clean after the team
   has checked a list.
6. **Freeze:** after the local test is approved.

## Differences from Cicle

- This is a **merge into existing work items**. The Cicle importer only creates and skips, so it needs a reviewed list of the
  matching machines and a rule for each field. The dump matters more here.
- People may have changed those items in Plane since 29 December. Never overwrite that silently.

Next step: answers to the six questions, then the list of matching machines for the production team.
