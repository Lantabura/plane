/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
// Shared helpers of the acceptance scripts (Playwright, plain Node ESM, no build step).
//
// Environment (all optional):
//   BASE_URL      where the local stack answers          default http://localhost:8080  (`LB_PORT` of lantabura/local)
//   BROWSER       chromium | firefox                     default chromium
//   CHROMIUM_PATH path of a Chromium/Chrome binary       default: /usr/bin/chromium, chromium-browser, google-chrome
//                 (none found: Playwright's own build, install it with `npx playwright install chromium`)
//   WORKSPACE     workspace slug                         default lantabura-local
//   PROJECT       project id                             default: the project named PROJECT_NAME
//   PROJECT_NAME  name of the seeded project             default Realtime Test
//   PASSWORD      password of a@, b@, c@example.com      default LocalOnly-123! (the public password of the local seed)
//   OUT           folder for screenshots                 default lantabura/acceptance/out (git-ignored)
//   VH            viewport height                        default 900
import { chromium, firefox } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const BASE = process.env.BASE_URL ?? process.env.BASE ?? "http://localhost:8080";
export const WS = process.env.WORKSPACE ?? "lantabura-local";
export const PASSWORD = process.env.PASSWORD ?? "LocalOnly-123!";
export const BROWSER = process.env.BROWSER ?? "chromium";
export const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(OUT, { recursive: true });

const chromiumPath = () =>
  process.env.CHROMIUM_PATH ??
  ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find((p) => existsSync(p));

export const launch = (name = BROWSER) => {
  // Playwright's Firefox ships with its PDF viewer off (`pdfjs.disabled`), so a PDF shown in a frame downloads;
  // a user's Firefox has it on (r6-preview). Headless Firefox also reports no mouse (`hover: none`), so styles shown on
  // hover never apply; 6 = a fine pointer (2) that hovers (4), as on a desktop (r8-quick-actions)
  const firefoxUserPrefs = {
    "pdfjs.disabled": false,
    "ui.primaryPointerCapabilities": 6,
    "ui.allPointerCapabilities": 6,
  };
  if (name === "firefox") return firefox.launch({ headless: true, firefoxUserPrefs });
  if (name !== "chromium") throw new Error(`BROWSER must be chromium or firefox, got ${name}`);
  return chromium.launch({ executablePath: chromiumPath(), headless: true, args: ["--no-sandbox"] });
};

export async function login(browser, user) {
  const context = await browser.newContext({ viewport: { width: 1500, height: Number(process.env.VH ?? 900) } });
  trackRequests(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(BASE + "/");
  await page.fill('input[name="email"]', `${user}@example.com`);
  await page.click('button[type="submit"]');
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !/^\/?$/.test(url.pathname), { timeout: 60000 });
  return { context, page };
}

export async function api(context, method, path, data) {
  const res = await context.request.fetch(BASE + path, {
    method,
    data,
    headers: { "content-type": "application/json" },
  });
  const text = await res.text();
  if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Requests in flight per context, without the realtime event stream; kept by `trackRequests`. */
const inFlight = new WeakMap();
const LONG_LIVED = /\/realtime\/events|\/live\//;
function trackRequests(context) {
  const open = new Set();
  inFlight.set(context, open);
  context.on("request", (r) => {
    if (!LONG_LIVED.test(r.url())) open.add(r);
  });
  const done = (r) => open.delete(r);
  context.on("requestfinished", done);
  context.on("requestfailed", done);
}

/**
 * Waits until the page has loaded and no request has been in flight for `quietMs`: Playwright's "networkidle"
 * without the realtime event stream. "networkidle" itself never comes on an app page, because
 * `/realtime/events` stays open, so every such wait ran out its whole timeout (30 s). Needs a context from
 * `login`; for another one, finished resources of the page are counted instead.
 */
export async function networkQuiet(page, { quietMs = 500, timeout = 15000 } = {}) {
  await page.waitForLoadState("load").catch(() => {});
  const open = inFlight.get(page.context());
  const t0 = Date.now();
  let last = -1;
  let since = Date.now();
  while (Date.now() - t0 < timeout) {
    // a page in the middle of a navigation has no count (-1): never quiet
    const count = open
      ? open.size
      : await page.evaluate(() => performance.getEntriesByType("resource").length).catch(() => -1);
    if (count === -1 || (open ? count > 0 : count !== last)) {
      last = count;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

// The project id is found once, after the first login. `P` and `boardUrl` are live bindings:
// importers see the value `useProject` sets.
export let P = process.env.PROJECT;
export let boardUrl = P ? `${BASE}/${WS}/projects/${P}/issues/` : "";
export async function useProject(context) {
  if (!P) {
    const name = process.env.PROJECT_NAME ?? "Realtime Test";
    const list = await api(context, "GET", `/api/workspaces/${WS}/projects/`);
    const found = (Array.isArray(list) ? list : (list.results ?? [])).find((p) => p.name === name);
    if (!found) throw new Error(`project "${name}" not found in workspace ${WS}; set PROJECT or PROJECT_NAME`);
    P = found.id;
  }
  boardUrl = `${BASE}/${WS}/projects/${P}/issues/`;
  return P;
}

export async function setLayout(context, display) {
  return api(context, "PATCH", `/api/workspaces/${WS}/projects/${P}/user-properties/`, { display_filters: display });
}

/**
 * Opens the peek of work item `name` from the project's list, as a user does. The list renders only the rows in
 * view, so it is ordered newest first (the user's own display filters) and the new work item is the first row.
 * Restore with `setLayout(context, LIST_DEFAULT)` at the end of the script.
 */
export const LIST_DEFAULT = { layout: "list", order_by: "sort_order" };
export async function openPeekFromList(page, context, name) {
  await setLayout(context, { layout: "list", order_by: "-created_at" });
  await page.goto(`${BASE}/${WS}/projects/${P}/issues/`);
  await networkQuiet(page);
  await page.getByText(name, { exact: true }).first().click({ timeout: 20000 });
}

/** YYYY-MM-DD, `days` from today (the seed's dates are relative to the day it ran). */
export const isoDay = (days = 0) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

/**
 * Console messages that are not a defect of the fork: Firefox reports a closed event stream on navigation,
 * fonts that need the internet, 40x answers a guest gets for features it may not use, and React #418 on load
 * (hydration text mismatch of upstream, already in the official image). Firefox also logs a tiptap "editor view
 * is not available" when a peek closes (the description editor unmounts; same in lb.4.1), and an empty-state
 * illustration whose lazy chunk is left behind by a quick navigation (packages/blocks).
 */
export const isIgnoredConsole = (text) =>
  /^undefined$|favicon|ResizeObserver|#418|status of 40[0134]|interrupted while the page was loading|downloadable font|editor view is not available|failed to resolve from its chunk|Failed to fetch (favorites|project navigation preferences|sidebar preferences)/.test(
    text
  );
