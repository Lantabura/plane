// plane-realtime: tells open Plane boards that a project's work items changed.
//
// Polls the Plane database (read-only role) for rows whose updated_at moved, and pushes
// "project X changed" over Server-Sent Events to logged-in users who are members of that
// project. The browser script (client.js) decides when it is safe to reload the page.
import { SQL } from "bun";

const PORT = Number(process.env.PORT ?? 3000);
const POLL_MS = Number(process.env.POLL_MS ?? 1500);
const PLANE_API_URL = (process.env.PLANE_API_URL ?? "http://api:8000").replace(/\/$/, "");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");

const sql = new SQL(DATABASE_URL, { max: 3 });

// Tables whose changes are visible on a board. All have id, project_id, updated_by_id, updated_at.
const TABLES = ["issues", "cycle_issues", "module_issues", "issue_assignees", "issue_labels"];
// A row committed late can carry an updated_at older than the newest one already seen,
// so every poll looks back this far and drops rows it has already reported.
const OVERLAP_MS = 5000;

type Client = {
  userId: string;
  projects: Set<string>;
  projectsAt: number;
  send: (chunk: string) => void;
};
const clients = new Set<Client>();
const enc = new TextEncoder();

let watermarkUs = 0n; // newest updated_at seen, in microseconds since epoch
const seen = new Map<string, number>(); // "table:id:us" -> time first seen
let lastPollOk = 0;
let lastPollError = "";

const pollQuery = TABLES.map(
  (t) =>
    `SELECT '${t}' AS t, id::text AS id, project_id::text AS p, updated_by_id::text AS a,
            (extract(epoch FROM updated_at) * 1000000)::bigint AS us
       FROM ${t} WHERE updated_at > to_timestamp($1::double precision / 1000000)`,
).join("\nUNION ALL\n");

async function initWatermark() {
  const [row] = await sql`SELECT (extract(epoch FROM now()) * 1000000)::bigint AS us`;
  watermarkUs = BigInt(row.us);
}

async function poll() {
  const since = watermarkUs - BigInt(OVERLAP_MS * 1000);
  const rows = await sql.unsafe(pollQuery, [since.toString()]);
  const changed = new Map<string, Set<string>>(); // project -> actors
  const now = Date.now();
  for (const r of rows) {
    const us = BigInt(r.us);
    const key = `${r.t}:${r.id}:${us}`;
    if (seen.has(key)) continue;
    seen.set(key, now);
    if (us > watermarkUs) watermarkUs = us;
    if (!changed.has(r.p)) changed.set(r.p, new Set());
    changed.get(r.p)!.add(r.a ?? "");
  }
  for (const [k, at] of seen) if (now - at > OVERLAP_MS * 4) seen.delete(k);
  for (const [project, actors] of changed) broadcast(project, [...actors]);
}

async function pollLoop() {
  for (;;) {
    try {
      if (watermarkUs === 0n) await initWatermark();
      await poll();
      lastPollOk = Date.now();
      lastPollError = "";
    } catch (e) {
      lastPollError = String(e);
      console.error("poll failed:", e);
    }
    await Bun.sleep(POLL_MS);
  }
}

async function memberProjects(userId: string): Promise<Set<string>> {
  const rows = await sql`
    SELECT project_id::text AS p FROM project_members
     WHERE member_id = ${userId}::uuid AND is_active AND deleted_at IS NULL`;
  return new Set(rows.map((r: { p: string }) => r.p));
}

async function broadcast(project: string, actors: string[]) {
  const data = `event: change\ndata: ${JSON.stringify({ p: project, a: actors })}\n\n`;
  for (const c of clients) {
    if (Date.now() - c.projectsAt > 60_000) {
      try {
        c.projects = await memberProjects(c.userId);
        c.projectsAt = Date.now();
      } catch (e) {
        console.error("membership refresh failed:", e);
      }
    }
    if (c.projects.has(project)) c.send(data);
  }
}

// Session check: ask Plane's API who owns this cookie. Cached briefly per cookie.
const authCache = new Map<string, { userId: string | null; at: number }>();
async function userFromCookie(cookie: string | null, host: string | null): Promise<string | null> {
  if (!cookie) return null;
  const hit = authCache.get(cookie);
  if (hit && Date.now() - hit.at < 60_000) return hit.userId;
  let userId: string | null = null;
  try {
    const headers: Record<string, string> = { cookie, accept: "application/json" };
    if (host) headers["x-forwarded-host"] = host;
    const res = await fetch(`${PLANE_API_URL}/api/users/me/`, { headers, redirect: "manual" });
    if (res.ok) {
      const body = (await res.json()) as { id?: string };
      userId = typeof body.id === "string" ? body.id : null;
    }
  } catch (e) {
    console.error("auth check failed:", e);
    return null; // do not cache transport errors
  }
  authCache.set(cookie, { userId, at: Date.now() });
  if (authCache.size > 5000) authCache.clear();
  return userId;
}

const clientJs = await Bun.file(new URL("./client.js", import.meta.url)).text();

function route(pathname: string): string {
  // Reached as /realtime/... through Plane's proxy; also accept the bare path.
  return pathname.startsWith("/realtime/") ? pathname.slice("/realtime".length) : pathname;
}

const server = Bun.serve({
  port: PORT,
  idleTimeout: 0,
  async fetch(req, srv) {
    const url = new URL(req.url);
    const path = route(url.pathname);

    if (path === "/client.js") {
      return new Response(clientJs, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    }

    if (path === "/health") {
      const healthy = Date.now() - lastPollOk < POLL_MS * 10;
      return Response.json(
        { ok: healthy, clients: clients.size, lastPollOk, lastPollError },
        { status: healthy ? 200 : 503 },
      );
    }

    if (path === "/events") {
      const userId = await userFromCookie(req.headers.get("cookie"), req.headers.get("host"));
      // 204 makes EventSource stop retrying; the browser script retries later on its own.
      if (!userId) return new Response(null, { status: 204 });
      let projects: Set<string>;
      try {
        projects = await memberProjects(userId);
      } catch (e) {
        console.error("membership lookup failed:", e);
        return new Response("unavailable", { status: 503 });
      }
      srv.timeout(req, 0);

      let client: Client;
      let ping: ReturnType<typeof setInterval>;
      const stream = new ReadableStream({
        start(controller) {
          const send = (chunk: string) => {
            try {
              controller.enqueue(enc.encode(chunk));
            } catch {
              cleanup();
            }
          };
          client = { userId, projects, projectsAt: Date.now(), send };
          clients.add(client);
          send(`retry: 5000\nevent: hello\ndata: ${JSON.stringify({ me: userId })}\n\n`);
          // Comment lines keep Cloudflare (100 s idle limit) and proxies from closing the stream.
          ping = setInterval(() => send(": ping\n\n"), 20_000);
        },
        cancel() {
          cleanup();
        },
      });
      const cleanup = () => {
        clearInterval(ping);
        if (client) clients.delete(client);
      };
      req.signal.addEventListener("abort", cleanup);

      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          "x-accel-buffering": "no",
        },
      });
    }

    return new Response("not found", { status: 404 });
  },
});

console.log(`plane-realtime listening on :${server.port}, polling every ${POLL_MS} ms`);
pollLoop();
