/* oxlint-disable eslint/no-await-in-loop -- sequential browser script */
// R3 (lb.4): sidebar project list, removed member, Your Work, workspace views, estimates, default state,
// List layout highlight. A changes things through the API, B watches. Ids match CRITERIA.md "R3".
import {
  launch,
  login,
  api,
  boardUrl,
  useProject,
  isIgnoredConsole,
  WS,
  P,
  BASE,
  sleep,
  networkQuiet,
} from "./lib.mjs";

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
const meB = await api(b.context, "GET", "/api/users/me/");

const consoleErrors = [];
const requests = [];
b.page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
});
b.page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 200)}`));
b.page.on("request", (r) => {
  if (r.method() === "GET") requests.push({ t: Date.now(), url: r.url() });
});

const hasText = (text) => b.page.evaluate((needle) => document.body.innerText.includes(needle), text);
const highlighted = () => b.page.evaluate(() => document.querySelectorAll(".lantabura-remote-highlight").length);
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
  // the previous page finishes its requests first (see r5.mjs)
  await networkQuiet(b.page);
  await b.page.goto(url);
  await networkQuiet(b.page);
  await sleep(2000);
};
const issues = async () => (await api(a.context, "GET", `${base}/v2/issues/?per_page=100`)).results;
/** A work item B has on screen: long lists render only the rows in view, and other scripts add rows. */
const visibleIssue = async () => {
  const names = await b.page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((e) => e.children.length === 0 && e.getClientRects().length > 0)
      .map((e) => e.textContent?.trim())
  );
  const all = await issues();
  // smoke.mjs creates "Bulk <n>" in every run: a name that is not unique may belong to a row not on screen
  return all.find((i) => names.includes(i.name) && all.filter((j) => j.name === i.name).length === 1);
};

// ---- 1, 2: sidebar and the removed member ----
if (want("1") || want("2")) {
  const name = `R3 Project ${rnd}`;
  const project = await api(a.context, "POST", `/api/workspaces/${WS}/projects/`, {
    name,
    identifier: `R${rnd}`.toUpperCase().slice(0, 5),
    network: 2,
  });
  await settle(`${BASE}/${WS}/projects/${P}/issues/`);

  await api(a.context, "POST", `/api/workspaces/${WS}/projects/${project.id}/members/`, {
    members: [{ member_id: meB.id, role: 15 }],
  });
  let s = await until(() => hasText(name));
  record("1a", "added to a project: it shows in B's sidebar", ok(s), fmt(s));

  const renamed = `${name} renamed`;
  await api(a.context, "PATCH", `/api/workspaces/${WS}/projects/${project.id}/`, { name: renamed });
  s = await until(() => hasText(renamed));
  record("1b", "project renamed: B's sidebar follows", ok(s), fmt(s));

  // B inside the project, then removed
  await settle(`${BASE}/${WS}/projects/${project.id}/issues/`);
  const members = await api(a.context, "GET", `/api/workspaces/${WS}/projects/${project.id}/members/`);
  const row = members.find((m) => m.member === meB.id);
  await api(a.context, "DELETE", `/api/workspaces/${WS}/projects/${project.id}/members/${row.id}/`);
  s = await until(() => !b.page.url().includes(project.id));
  const toast = await until(() => hasText("dikeluarkan") || hasText("removed from"), 2000);
  record(
    "2",
    "removed from the project: B gets a toast and leaves its pages",
    ok(s) && toast !== null && /\/projects\/?$/.test(new URL(b.page.url()).pathname),
    `${fmt(s)}, toast ${toast === null ? "missing" : "shown"}, at ${new URL(b.page.url()).pathname}`
  );
  await b.page.screenshot({ path: `out/r3-2-${process.env.BROWSER ?? "chromium"}.png` }).catch(() => {});
  await api(a.context, "DELETE", `/api/workspaces/${WS}/projects/${project.id}/`).catch(() => {});
}

// ---- 3: Your Work ----
if (want("3")) {
  const x = (await issues()).find((i) => !i.assignee_ids?.includes(meB.id));
  await settle(`${BASE}/${WS}/profile/${meB.id}/assigned/`);
  await api(a.context, "PATCH", `${base}/issues/${x.id}/`, { assignee_ids: [...(x.assignee_ids ?? []), meB.id] });
  let s = await until(() => hasText(x.name));
  record("3a", "assigned to B: the work item shows in B's Your Work", ok(s), fmt(s));
  const renamed = `${x.name} ${rnd}`;
  await api(a.context, "PATCH", `${base}/issues/${x.id}/`, { name: renamed });
  s = await until(async () => (await hasText(renamed)) && (await highlighted()) > 0);
  record("3b", "renamed: B's row follows, with the highlight", ok(s), fmt(s));
  await api(a.context, "PATCH", `${base}/issues/${x.id}/`, { assignee_ids: x.assignee_ids ?? [], name: x.name });
  s = await until(async () => !(await hasText(renamed)) && !(await hasText(x.name)));
  record("3c", "unassigned: the row leaves B's Your Work", ok(s), fmt(s));
}

// ---- 4, 5: workspace views ----
if (want("4") || want("5")) {
  await settle(`${BASE}/${WS}/workspace-views/all-issues/`);
  // a new work item is the newest row (the view sorts by creation) and has a name no other row has
  const y = await api(a.context, "POST", `${base}/issues/`, { name: `R3 Item ${rnd}` });
  let s = await until(() => hasText(y.name));
  record("4a", "All work items: a new work item shows in B", ok(s), fmt(s));
  await sleep(2000);
  const renamed = `${y.name} renamed`;
  await api(a.context, "PATCH", `${base}/issues/${y.id}/`, { name: renamed });
  s = await until(async () => (await hasText(renamed)) && (await highlighted()) > 0);
  record("4b", "All work items: a renamed work item follows in B, with the highlight", ok(s), fmt(s));
  await api(a.context, "DELETE", `${base}/issues/${y.id}/`).catch(() => {});

  // v1.5.1 lists the views in the breadcrumb dropdown: open it first
  await b.page
    .locator("button", { hasText: /^(All work items|Semua work item)$/ })
    .first()
    .click();
  await sleep(500);
  const viewName = `R3 View ${rnd}`;
  const view = await api(a.context, "POST", `/api/workspaces/${WS}/views/`, { name: viewName, access: 1 });
  s = await until(() => hasText(viewName));
  record("5", "new workspace view: it shows in B's view list", ok(s), fmt(s));
  await api(a.context, "DELETE", `/api/workspaces/${WS}/views/${view.id}/`).catch(() => {});
}

// ---- 6, 7: estimates (bulk_update) and the default state (QuerySet.update) ----
if (want("6")) {
  await settle(`${BASE}/${WS}/settings/projects/${P}/estimates/`);
  const existing = await api(a.context, "GET", `${base}/estimates/`);
  let estimate = existing.find((e) => !e.last_used) ?? existing[0];
  if (!estimate) {
    estimate = await api(a.context, "POST", `${base}/estimates/`, {
      estimate: { name: `R3 Estimate ${rnd}`, type: "categories" },
      estimate_points: [
        { key: 1, value: "S" },
        { key: 2, value: "M" },
        { key: 3, value: "L" },
      ],
    });
    await sleep(3000);
  }
  const detail = await api(a.context, "GET", `${base}/estimates/${estimate.id}/`);
  const point = detail.points[0];
  const t0 = Date.now();
  await api(a.context, "PATCH", `${base}/estimates/${estimate.id}/`, {
    estimate_points: [{ id: point.id, key: point.key, value: `V${rnd}` }],
  });
  const s = await until(fetchedAfter(t0, /\/estimates\/(\?|$)/));
  record("6", "estimate point edited (bulk_update): B refetches the estimates", ok(s), fmt(s));
}
if (want("7")) {
  await settle(`${BASE}/${WS}/settings/projects/${P}/states/`);
  const states = await api(a.context, "GET", `${base}/states/`);
  const current = states.find((st) => st.default);
  const next = states.find((st) => !st.default && st.group !== "triage");
  const t0 = Date.now();
  await api(a.context, "POST", `${base}/states/${next.id}/mark-default/`, {});
  const s = await until(fetchedAfter(t0, /\/states\/(\?|$)/));
  record("7", "default state changed (QuerySet.update): B refetches the states", ok(s), fmt(s));
  if (current) await api(a.context, "POST", `${base}/states/${current.id}/mark-default/`, {});
}

// ---- 8: highlight in the List layout ----
if (want("8")) {
  const props = await api(b.context, "GET", `${base}/user-properties/`);
  await api(b.context, "PATCH", `${base}/user-properties/`, {
    display_filters: { ...props.display_filters, layout: "list" },
  });
  await settle(boardUrl);
  const z = await visibleIssue();
  await api(a.context, "PATCH", `${base}/issues/${z.id}/`, { priority: z.priority === "high" ? "low" : "high" });
  const s = await until(async () => (await highlighted()) > 0);
  record("8", "List layout: a remote change highlights the row in B", ok(s), fmt(s));
  await api(a.context, "PATCH", `${base}/issues/${z.id}/`, { priority: z.priority });
  await api(b.context, "PATCH", `${base}/user-properties/`, { display_filters: props.display_filters });
}

await sleep(1000);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors on B", relevant.length === 0, relevant.slice(0, 3).join(" || "));
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
