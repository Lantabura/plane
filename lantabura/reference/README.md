# Reference copies (read-only)

Snapshots taken on 2026-12-11 from the live server, before the fork was deployed:

- `server.ts`, `client.js`: the old `plane-realtime` service, which reloaded the whole page.
  `server.ts` holds the proven polling and SSE design to reuse.
- `web.Caddyfile.live`, `proxy.Caddyfile.live`: the Caddyfiles that Coolify bind-mounts into the
  official images.

Do not edit these files. The real code lives in `apps/realtime`, `apps/web/caddy` and `apps/proxy`.
