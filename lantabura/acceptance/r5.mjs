/* oxlint-disable eslint/no-await-in-loop -- sequential browser script */
// R3 part 2 (lb.5): workspace view display filters, the open project view, Intake, project detail, the Pages
// list and an open page, Home. A changes things through the API, B watches. Ids match CRITERIA.md "R3 part 2".
import { launch, login, api, useProject, isIgnoredConsole, WS, P, BASE, sleep, networkQuiet } from "./lib.mjs";

const ONLY = process.env.ONLY?.split(",");
const want = (id) => !ONLY || ONLY.some((o) => id.startsWith(o));
const rnd = Math.random().toString(36).slice(2, 6);
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};

const browser = await launch();
const a = await login(browser, "a");
const b = await login(browser, "b");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;

const consoleErrors = [];
const requests = [];
b.page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
});
b.page.on("pageerror", (e) =>
  consoleErrors.push(`pageerror at ${new URL(b.page.url()).pathname}: ${String(e).slice(0, 200)}`)
);
b.page.on("request", (r) => {
  if (r.method() === "GET") requests.push({ t: Date.now(), url: r.url() });
});

const hasText = (text) => b.page.evaluate((needle) => document.body.innerText.includes(needle), text);
/** polls until pred() is truthy; returns seconds or null */
const until = async (pred, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await pred()) return (Date.now() - t0) / 1000;
    await sleep(100);
  }
  return null;
};
const fmt = (s) => (s === null ? "not within 8 s" : `${s.toFixed(1)} s`);
const ok = (s) => s !== null && s <= 3.5;
const fetchedAfter = (t0, re) => () => requests.some((r) => r.t >= t0 && re.test(r.url));
const settle = async (url) => {
  // what a remote change made the previous page fetch must end first: a request cut off by the navigation rejects
  // with `undefined` in upstream's services, an unhandled rejection that Firefox reports as a page error
  await networkQuiet(b.page);
  // Firefox reports NS_ERROR_FAILURE when the app redirects during the load (work item URLs): the page loads anyway
  await b.page.goto(url).catch(async (error) => {
    if (!String(error).includes("NS_ERROR_FAILURE")) throw error;
    await b.page.waitForLoadState("load").catch(() => {});
  });
  await networkQuiet(b.page);
  await sleep(2000);
};
/** Counts the page reloads of B: a realtime change must never navigate. */
let navigations = 0;
// a full load only: the Intake page selects its first item through the URL (same document), which is fine
b.page.on("load", () => {
  navigations += 1;
});
const noReload = async (fn) => {
  const before = navigations;
  const value = await fn();
  return { value, reloaded: navigations !== before };
};
const issues = async () => (await api(a.context, "GET", `${base}/v2/issues/?per_page=100`)).results;

// ---- 1: display filters of an open workspace view ----
if (want("1")) {
  const view = await api(a.context, "POST", `/api/workspaces/${WS}/views/`, {
    name: `R5 View ${rnd}`,
    access: 1,
    display_filters: { layout: "spreadsheet", order_by: "-created_at" },
  });
  await settle(`${BASE}/${WS}/workspace-views/${view.id}/`);
  // the first check after login: give the event stream of a fresh tab time to connect
  await sleep(2000);
  const t0 = Date.now();
  const { value: s, reloaded } = await noReload(async () => {
    await api(a.context, "PATCH", `/api/workspaces/${WS}/views/${view.id}/`, {
      display_filters: { layout: "spreadsheet", order_by: "priority" },
    });
    return until(fetchedAfter(t0, /order_by=priority/));
  });
  record(
    "1",
    "workspace view: a remote display filter change (order) is applied in B",
    ok(s) && !reloaded,
    `${fmt(s)}${reloaded ? ", reloaded" : ""}`
  );
  await api(a.context, "DELETE", `/api/workspaces/${WS}/views/${view.id}/`).catch(() => {});
}

// ---- 2: filters of an open project view ----
if (want("2")) {
  const all = await issues();
  const urgent = all.find((i) => i.priority === "urgent") ?? all[0];
  if (urgent.priority !== "urgent")
    await api(a.context, "PATCH", `${base}/issues/${urgent.id}/`, { priority: "urgent" });
  const other = all.find(
    (i) => i.priority !== "urgent" && i.id !== urgent.id && all.filter((j) => j.name === i.name).length === 1
  );
  const view = await api(a.context, "POST", `${base}/views/`, {
    name: `R5 PView ${rnd}`,
    rich_filters: { priority__in: other.priority },
    display_filters: { layout: "list" },
  });
  await settle(`${BASE}/${WS}/projects/${P}/views/${view.id}/`);
  const shownBefore = await hasText(other.name);
  const { value: s, reloaded } = await noReload(async () => {
    await api(a.context, "PATCH", `${base}/views/${view.id}/`, { rich_filters: { priority__in: "urgent" } });
    return until(async () => !(await hasText(other.name)) && (await hasText(urgent.name)));
  });
  record(
    "2",
    "project view: a remote filter change is applied in B",
    shownBefore && ok(s) && !reloaded,
    `${shownBefore ? "" : "row not shown before, "}${fmt(s)}${reloaded ? ", reloaded" : ""}`
  );

  // an unsaved layout survives the window getting focus again (upstream refetched the view's filters on focus)
  const boardMarkers = () =>
    b.page.evaluate(() => document.querySelectorAll('[class*="kanban"], [id*="kanban"]').length);
  // the layout buttons are labelled in the user's language
  await b.page
    .locator('button[aria-label="Tata Letak Papan"], button[aria-label="Board layout"]')
    .first()
    .click({ force: true });
  await sleep(2500);
  const switched = (await boardMarkers()) > 0;
  await b.page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await sleep(3000);
  const kept = (await boardMarkers()) > 0;
  record(
    "2b",
    "project view: an unsaved Kanban layout stays when the window gets focus again",
    switched && kept,
    `switched ${switched}, kept ${kept}`
  );
  await api(a.context, "DELETE", `${base}/views/${view.id}/`).catch(() => {});
}

// ---- 3: Intake ----
if (want("3")) {
  await api(a.context, "PATCH", `${base}/`, { inbox_view: true });
  await settle(`${BASE}/${WS}/projects/${P}/intake/`);
  const name = `R5 Intake ${rnd}`;
  const { value: s, reloaded } = await noReload(async () => {
    await api(a.context, "POST", `${base}/intake-issues/`, { issue: { name, priority: "none" } });
    return until(() => hasText(name));
  });
  record(
    "3a",
    "Intake: a new intake work item shows in B",
    ok(s) && !reloaded,
    `${fmt(s)}${reloaded ? ", reloaded" : ""}`
  );
  const list = await api(a.context, "GET", `${base}/intake-issues/`);
  const rows = Array.isArray(list) ? list : (list.results ?? []);
  const row = rows.find((r) => (r.issue?.name ?? r.name) === name);
  const issueId = row?.issue?.id ?? row?.issue_detail?.id ?? row?.id;
  if (issueId) {
    const renamed = `${name} renamed`;
    await api(a.context, "PATCH", `${base}/intake-issues/${issueId}/`, { issue: { name: renamed } });
    const r = await until(() => hasText(renamed));
    record("3b", "Intake: a renamed intake work item follows in B", ok(r), fmt(r));
    await api(a.context, "DELETE", `${base}/intake-issues/${issueId}/`).catch(() => {});
    const d = await until(async () => !(await hasText(renamed)));
    record("3c", "Intake: a deleted intake work item leaves B's list", ok(d), fmt(d));
  } else
    record("3b", "Intake: the created item was found through the API", false, JSON.stringify(rows[0]).slice(0, 200));
}

// ---- 4: project detail ----
if (want("4")) {
  await settle(`${BASE}/${WS}/projects/${P}/issues/`);
  const project = await api(a.context, "GET", `${base}/`);
  const t0 = Date.now();
  await api(a.context, "PATCH", `${base}/`, { module_view: !project.module_view });
  const s = await until(fetchedAfter(t0, new RegExp(`/projects/${P}/(\\?|$)`)));
  record("4", "project detail: a remote feature toggle makes B fetch the open project's detail", ok(s), fmt(s));
  await api(a.context, "PATCH", `${base}/`, { module_view: project.module_view });
}

// ---- 5, 6: Pages list and an open page ----
if (want("5") || want("6")) {
  await api(a.context, "PATCH", `${base}/`, { page_view: true });
  await settle(`${BASE}/${WS}/projects/${P}/pages/`);
  const name = `R5 Page ${rnd}`;
  const { value: s, reloaded } = await noReload(async () => {
    const created = await api(a.context, "POST", `${base}/pages/`, { name, access: 0 });
    globalThis.r5Page = created;
    return until(() => hasText(name));
  });
  const page = globalThis.r5Page;
  record(
    "5a",
    "Pages list: a new public page shows in B",
    ok(s) && !reloaded,
    `${fmt(s)}${reloaded ? ", reloaded" : ""}`
  );
  const renamed = `${name} renamed`;
  await api(a.context, "PATCH", `${base}/pages/${page.id}/`, { name: renamed });
  let r = await until(() => hasText(renamed));
  record("5b", "Pages list: a renamed page follows in B", ok(r), fmt(r));

  const secret = `R5 Private ${rnd}`;
  await api(a.context, "POST", `${base}/pages/`, { name: secret, access: 1 });
  await sleep(3000);
  record("5c", "Pages list: A's new private page does not show in B", !(await hasText(secret)));

  if (want("6")) {
    await settle(`${BASE}/${WS}/projects/${P}/pages/${page.id}/`);
    await api(a.context, "POST", `${base}/pages/${page.id}/lock/`, {});
    r = await until(() => b.page.evaluate(() => !document.querySelector('.ProseMirror[contenteditable="true"]')));
    record("6a", "open page locked by A: B's editor turns read-only", ok(r), fmt(r));
    await api(a.context, "DELETE", `${base}/pages/${page.id}/lock/`, {}).catch(() => {});
    await api(a.context, "POST", `${base}/pages/${page.id}/archive/`, {});
    await sleep(1500);
    await api(a.context, "DELETE", `${base}/pages/${page.id}/`);
    r = await until(() => /\/pages\/?$/.test(new URL(b.page.url()).pathname));
    record(
      "6b",
      "open page deleted by A: B is taken to the Pages list",
      ok(r),
      `${fmt(r)}, at ${new URL(b.page.url()).pathname}`
    );
  }
}

// ---- 7: Home ----
if (want("7")) {
  const all = await issues();
  // with labels, so that the peek check (7c) has names to show
  const x = all.find((i) => all.filter((j) => j.name === i.name).length === 1 && i.label_ids?.length > 0);
  // a visit puts the work item into B's recents
  await settle(`${BASE}/${WS}/projects/${P}/issues/${x.id}/`);
  await settle(`${BASE}/${WS}/`);
  const listed = await hasText(x.name);
  const renamed = `${x.name} ${rnd}`;
  const { value: s, reloaded } = await noReload(async () => {
    await api(a.context, "PATCH", `${base}/issues/${x.id}/`, { name: renamed });
    return until(() => hasText(renamed));
  });
  record(
    "7",
    "Home: a renamed recent work item follows in B, without reload",
    listed && ok(s) && !reloaded,
    `${listed ? "" : "not in recents, "}${fmt(s)}${reloaded ? ", reloaded" : ""}`
  );
  await api(a.context, "PATCH", `${base}/issues/${x.id}/`, { name: x.name });

  // the work item opened last comes first, also when it was first visited long ago
  const y = all.find((i) => i.id !== x.id && all.filter((j) => j.name === i.name).length === 1);
  await settle(`${BASE}/${WS}/projects/${P}/issues/${y.id}/`);
  await settle(`${BASE}/${WS}/projects/${P}/issues/${x.id}/`);
  await settle(`${BASE}/${WS}/`);
  const position = (name) => b.page.evaluate((n) => document.body.innerText.indexOf(n), name);
  const [px, py] = [await position(x.name), await position(y.name)];
  record(
    "7b",
    "Home: the work item opened last is first in Recents",
    px >= 0 && py >= 0 && px < py,
    `x at ${px}, y at ${py}`
  );

  // a peek from Home: the labels show their names, not ids (the project's lists are loaded for it)
  await b.page.getByText(x.name, { exact: true }).first().click();
  const uuids = () =>
    b.page.evaluate(
      () =>
        (document.body.innerText.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []).length
    );
  const named = await until(async () => (await uuids()) === 0 && (await hasText(x.name)), 6000);
  record("7c", "Home: a peek shows label names, not ids", named !== null, fmt(named));
  await networkQuiet(b.page);
  await sleep(3000);

  // opening a work item from Recents moves it to the top at once, while Home stays open
  await b.page.keyboard.press("Escape");
  await settle(`${BASE}/${WS}/`);
  const shown = (await api(b.context, "GET", `/api/workspaces/${WS}/recent-visits/?entity_name=issue`))
    .map((r) => r.entity_data?.name)
    .filter(Boolean);
  const byPosition = async () => {
    const text = await b.page.evaluate(() => document.body.innerText);
    return shown.filter((n) => text.includes(n)).toSorted((p, q) => text.indexOf(p) - text.indexOf(q));
  };
  const last = (await byPosition()).at(-1);
  await b.page.getByText(last, { exact: true }).first().click();
  // the peek loads fully before it is closed: closing at once aborts its requests (upstream logs them)
  await networkQuiet(b.page);
  await sleep(3000);
  await b.page.keyboard.press("Escape");
  const top = await until(async () => (await byPosition())[0] === last, 4000);
  record(
    "7e",
    "Home: a work item opened from Recents goes to the top without reload",
    top !== null,
    `${last}: ${fmt(top)}`
  );

  // a work item B creates in the modal shows in B's Recents
  const created = `R5 Created ${rnd}`;
  await b.page
    .getByText(/^(Work item baru|New work item)$/)
    .first()
    .click();
  await b.page.locator('[role="dialog"] input[name="name"]').first().fill(created);
  await b.page.locator('[role="dialog"] button[type="submit"]').first().click();
  const appear = await until(() => hasText(created), 8000);
  record("7d", "Home: a work item B creates shows in B's Recents", appear !== null, fmt(appear));
}

await sleep(1000);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors on B", relevant.length === 0, relevant.slice(0, 3).join(" || "));
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
