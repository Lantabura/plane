# Cicle to Plane, December 2026

One company of cicle.app moved into a new workspace on staging. The subscription ended on 2026-12-31. General method and
lessons: [`README.md`](README.md).

## Result

| Data                             | Cicle | Staging |
| -------------------------------- | ----- | ------- |
| Teams / projects (all private)   | 9     | 9       |
| Lists / states                   | 47    | 47      |
| Cards / work items (33 archived) | 231   | 231     |
| Check items                      | 2,758 | 2,758   |
| Comments and replies             | 1,607 | 1,607   |

1,369 files (3.6 GB) were exported. All are in Plane except one profile picture. The comparison with a new pull of
Cicle found three comment texts that differ, each explained: a text cut by MCP, a YouTube player turned into a link,
and an empty list number.

## Timeline (WIB)

| When          | What                                                                  |
| ------------- | --------------------------------------------------------------------- |
| 28 Dec, 15:50 | API documentation read, first access                                  |
| 28 Dec, 16:30 | Export starts; first preview on the local stack at 16:42              |
| 28 Dec, 17:26 | All texts copied through MCP                                          |
| 28 Dec, 20:29 | API export complete; final local import                               |
| 29 Dec, 07:30 | Freeze announced to the team                                          |
| 29 Dec, 10:42 | Dump, three accounts created, five memberships added                  |
| 29 Dec, 11:04 | Import on staging, 6 min (41 s on the laptop), without stopping Plane |
| 29 Dec, 11:41 | Last comparison and last check for new cards: nothing left            |

## Facts about Cicle

- Open API: `https://api-docs.cicle.app` (`llms.txt` lists the pages), base `https://primaryapi.cicle.app`. A user key
  acts as its owner; a company key sees one team.
- `GET /api/v1/teams` answered with an empty list for a member of all teams. Boards work with the ids from the browser.
- The board endpoint shows only active cards and about 20 per list unless it gets `filter=all`, `limitList` and `limitCard`.
- The limit is per endpoint and hour (35 for boards, checklists and comments); "Get Checklist Items" has its own.
- MCP: `https://mcp.cicle.app/mcp` with a key of its own. Pauses of about a minute when its limit is hit. It lists
  members with their e-mail, which the API does not.
- A board's counters can be stale: two cards reported 10 check items each and had none.
- Not available in the API: group chat, Blast, check-in, schedule, Bucket. They were left behind, as agreed.

## Left over

- On the server, `~/cicle-migration` of the SSH user: the export (3.6 GB), logs, two dumps and the old time zones. Delete the
  export only with the owner's OK; keep the dumps until then.
- On the owner's laptop: the complete export and the tools. With the subscription over, **this is the only full copy of
  the source besides the one on the server.**
- The owner was asked to revoke the API and MCP keys; not confirmed.
