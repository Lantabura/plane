# Moving data from another app into Plane

How to bring a team's data from another tool into our Plane, and what earlier moves taught. Read this before the next
one. One file per source:

| Source                     | What                                                               | Result                           |
| -------------------------- | ------------------------------------------------------------------ | -------------------------------- |
| [`cicle.md`](cicle.md)     | Cicle (cicle.app), one company: 9 teams, 231 cards, 1,607 comments | live on staging since 2026-12-29 |
| [`dicicle.md`](dicicle.md) | Dicicle (own Laravel app on our server), three spaces of one team  | analysed, paused 2026-12-29      |

**This repository is public.** No person's name, e-mail, customer name, key or exported row goes into these files, and
no export or importer with embedded ids is committed. Those stay on the laptop.

## Steps

1. **Ask first.** Source, scope, target workspace, people, finished and archived items, who checks, deadline. Ask when
   access to the source ends: that date, not the import, sets the schedule.
2. **Read the source, read-only.** Count everything per team: lists, items, archived items, checklists, comments,
   replies, files, and every person who appears anywhere, former members included. The counts are the reference for later.
3. **Agree on the mapping and the people** (tables below). One decision per question, each with a recommendation.
4. **Export everything to the laptop, files included,** in a resumable script, outside git.
5. **Import into the local stack** (`lantabura/local/README.md`) and verify. Show an early preview with partial data: the
   owner finds mapping mistakes faster in a browser than in a table.
6. **Freeze the source.** The owner tells the team to stop; updates go on paper. Then fetch the delta.
7. **Prepare the accounts** on staging, before the import, so that authors and assignees are real accounts.
8. **Staging, with the owner's OK per step:** last delta, fresh dump, copy the files, import, verify.
9. **Compare source and target item by item** with a new pull of the source, not with the export that was imported.
10. **The owner checks and signs off.** Only then ask to remove the temporary files on the server. Revoke the source's keys.

## Mapping that worked

| Source                                | Plane                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------- |
| Company                               | Workspace                                                                  |
| Team with one board                   | Project, private, with the same members as the team                        |
| List (column), empty and archived too | State with the same name and order; choose the state group by meaning      |
| Card                                  | Work item; archived stays archived                                         |
| Checklist                             | Heading plus to-do list in the description                                 |
| Assignee, date, file of a check item  | Text and link on the to-do line; the file is attached to the work item     |
| Comment, reply                        | Comment, reply, with the original author and time                          |
| Image in a text                       | Image in the editor, stored in Plane                                       |
| PDF, video, embedded player           | Link: the editor has no `iframe`                                           |
| Mention                               | `@Name` as plain text                                                      |
| Person who left                       | A shared owner account, with the original name at the start of the comment |

Check items became a to-do list, not sub-work items: of thousands of items almost none had an assignee, a date or a
file. Count that before choosing.

## The importer

Run it with Plane's own models in a one-off container of the backend image, next to the running API: same image, the
API container's environment and network (`--network container:<api>`), and the export and the scripts mounted read-only. No Plane
code and no schema changes. The database is faster than the API and keeps old dates, authors and finished items, but
it skips what the API does, so the script has to do that itself:

```bash
# $A = API container, $M = folder with export/, tools/ and config/; the process substitution keeps secrets off the disk
docker run --rm --memory 1500m --network container:$A \
  --env-file <(docker inspect $A --format '{{range .Config.Env}}{{println .}}{{end}}' | grep .) \
  -w /code -e PYTHONPATH=/code --entrypoint python \
  -v $M/export:/export:ro -v $M/tools:/tools:ro -v $M/config:/config:ro \
  "$(docker inspect $A --format '{{.Image}}')" /tools/<script>.py ...
```

- **`created_by` is blanked on save** outside a web request. Save with `disable_auto_set_user=True`.
- **`created_at` and `updated_at`** are set by Django: restore them with `QuerySet.update()` after the save.
- **`State.save()` overrides `sequence`:** set the column order with `update()` as well.
- **Each project** needs its hidden Triage state, one default state, and its members.
- **Files** go to the object storage plus a `FileAsset` row, in the right entity type. No link to the source may remain.
- **Dates:** the source stores UTC. Convert to Asia/Jakarta before cutting to a day, or due dates move one day back. Set
  the time zone of workspace and projects: Plane's default is UTC.
- **`external_source` and `external_id`** on every row make a second run skip what exists. It does not update changed
  rows, so take the delta before the import.
- **One transaction per project,** and stop when an active member has no account instead of falling back silently.
- No notification e-mail was sent by this route. Open tabs do see the import, through the realtime service.

## Accounts

- Invited people have no account until they accept. Create the missing ones with a random password nobody knows; they
  sign in with Google on the same e-mail. Never hand out an easy password, least of all for an admin.
- Ask who uses a shared or "inactive" account before assigning its work to someone else.
- Members of a team can differ from the people who work in it: list everyone who owns work in a team they are not in.

## Verify

- **Counts** per project: states, active and archived items, check items, comments, replies, files.
- **Item by item:** title, column, archive, author, assignees, dates, description, each check mark, comment text, author, time.
- **Files by content hash,** not only by number.
- **Access:** sign in locally as an ordinary member and as an admin. A workspace admin sees the names of all projects.
- **Look at it in a browser.** Counts cannot see that a PDF is there but not shown.
- Explain every difference before going on. Most are noise, and the real one hides among them.

## Lessons

| What happened                                                                     | Do next time                                                                                        |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| "Data cicle" was read as Plane's cycles; it was the app Cicle                     | Ask for a screenshot of the source in the first round                                               |
| The API allowed 35 requests per hour and endpoint; the full export took about 5 h | Read the limits on day one and estimate the hours before promising a date                           |
| More keys were offered to get around the limit                                    | One key, stay inside the limit. Use other official routes: MCP, another endpoint, or ask the vendor |
| The team list came back empty although the key was fine                           | Test another endpoint with an id from the browser's address before blaming access                   |
| MCP was fast, but hid files of check items and cut long texts                     | Fast route for an early copy and for comparing, complete route as the source                        |
| Signed file links expired within minutes                                          | Download files at once with the page that lists them                                                |
| The author was empty on every item, though all counts matched                     | Verify fields, not only counts, from the first local import                                         |
| 79 PDFs in comments were embedded and would not have been visible                 | List all HTML tags in the source and compare with what the editor supports                          |
| Profile pictures in mentions would have become large images                       | Handle mentions before images                                                                       |
| The delta reported 20 cards as gone: the request left out archives and paging     | Ask for archives and a high limit; a sudden loss is first a fault of the query                      |
| A card changed three hours after the freeze                                       | Take the delta right before the import, and check once more after it                                |
| An "inactive" shared account belonged to an active colleague                      | Confirm every account that is merged into another with the owner                                    |
| A long download stopped at the tool's time limit                                  | Make every step resumable, and say that the laptop must stay awake                                  |
| The tools and the export ended up in an agent's scratch folder                    | Choose a lasting folder outside git at the start, and write down where it is                        |
