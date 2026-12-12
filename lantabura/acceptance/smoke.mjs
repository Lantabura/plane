/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import {
  launch,
  login,
  api,
  setLayout,
  boardUrl,
  useProject,
  isIgnoredConsole,
  WS,
  P,
  BASE,
  OUT,
  sleep,
  isoDay,
} from "./lib.mjs";
const ONLY = process.env.ONLY?.split(",");
let base;
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};
const want = (id) => !ONLY || ONLY.includes(id);
const until = async (pred, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await pred()) return (Date.now() - t0) / 1000;
    await sleep(150);
  }
  return null;
};
const fmt = (s) => (s === null ? "not within 8 s" : `${s.toFixed(1)} s`);
const ok = (s) => s !== null && s <= 3.5;

const browser = await launch();
const a = await login(browser, "a");
const b = await login(browser, "b");
await useProject(a.context);
base = `/api/workspaces/${WS}/projects/${P}`;
const errors = [];
for (const [who, page] of [["B", b.page]]) {
  page.on("pageerror", (e) => {
    if (!isIgnoredConsole(String(e))) errors.push(`${who}: ${String(e).slice(0, 160)}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !isIgnoredConsole(m.text())) errors.push(`${who}: ${m.text().slice(0, 160)}`);
  });
}
const rectOf = (page, title) =>
  page.evaluate((title) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === title
    );
    const r = (el?.closest("a") ?? el)?.getBoundingClientRect();
    return r ? { x: Math.round(r.x), y: Math.round(r.y) } : null;
  }, title);
const weekday = (i) => {
  const d = new Date(`${i.target_date}T00:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5;
};
const has = (page, title) => rectOf(page, title).then((r) => r !== null);
const issues = async () => (await api(a.context, "GET", `${base}/v2/issues/?per_page=100`)).results;
const patch = (id, data) => api(a.context, "PATCH", `${base}/issues/${id}/`, data);

// S1 filters: priority = urgent
if (want("filters")) {
  const all = await issues();
  const urgent = all.filter((i) => i.priority === "urgent");
  const other = all.find((i) => i.priority !== "urgent" && i.priority !== "none");
  await api(b.context, "PATCH", `${base}/user-properties/`, {
    rich_filters: { priority__in: "urgent" },
    display_filters: { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: false },
  });
  await b.page.goto(boardUrl);
  await b.page.waitForTimeout(6000);
  const shownBefore = await has(b.page, other.name);
  await patch(other.id, { priority: "urgent" });
  const sIn = await until(() => has(b.page, other.name));
  await sleep(2500);
  await patch(other.id, { priority: "low" });
  const sOut = await until(async () => !(await has(b.page, other.name)));
  record(
    "filters",
    "active filter (priority = urgent): card enters when it matches, leaves when it stops",
    !shownBefore && ok(sIn) && ok(sOut),
    `enter ${fmt(sIn)}, leave ${fmt(sOut)} (${urgent.length} urgent at start)`
  );
  await b.page.screenshot({ path: `${OUT}/smoke-filters-B.png` });
  await api(b.context, "PATCH", `${base}/user-properties/`, { rich_filters: {} });
}

// S2 saved view
if (want("views")) {
  const all = await issues();
  const target = all.find((i) => i.priority !== "high");
  const view = await api(a.context, "POST", `${base}/views/`, {
    name: "High only",
    rich_filters: { priority__in: "high" },
    access: 1,
  });
  await b.page.goto(`${BASE}/${WS}/projects/${P}/views/${view.id}/`);
  await b.page.waitForTimeout(6000);
  const before = await has(b.page, target.name);
  await patch(target.id, { priority: "high" });
  const sIn = await until(() => has(b.page, target.name));
  await patch(target.id, { priority: "low" });
  const sOut = await until(async () => !(await has(b.page, target.name)));
  record(
    "views",
    "saved view (priority = high): card enters and leaves",
    !before && ok(sIn) && ok(sOut),
    `enter ${fmt(sIn)}, leave ${fmt(sOut)}`
  );
  await b.page.screenshot({ path: `${OUT}/smoke-view-B.png` });
}

// S3 swimlanes (sub-group by priority)
if (want("swimlane")) {
  await api(b.context, "PATCH", `${base}/user-properties/`, { rich_filters: {} });
  await setLayout(b.context, {
    layout: "kanban",
    group_by: "state",
    sub_group_by: "priority",
    show_empty_groups: true,
  });
  await b.page.goto(boardUrl);
  await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
  await sleep(4000);
  const all = await issues();
  let card, r0;
  for (const i of all.filter((x) => x.priority === "low")) {
    r0 = await rectOf(b.page, i.name);
    if (r0) {
      card = i;
      break;
    }
  }
  await patch(card.id, { priority: "urgent" });
  // a lane far below is not rendered: gone from the screen counts as moved too
  const s = await until(async () => {
    const r = await rectOf(b.page, card.name);
    return (r?.y ?? -1) !== r0.y;
  });
  record(
    "swimlane",
    "sub-grouped board (state x priority): card changes lane",
    ok(s),
    `${fmt(s)} (y ${r0?.y} -> ${(await rectOf(b.page, card.name))?.y})`
  );
  await b.page.screenshot({ path: `${OUT}/smoke-swimlane-B.png` });
  await patch(card.id, { priority: "low" });
  await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
}

// S4 calendar
if (want("calendar")) {
  await setLayout(b.context, { layout: "calendar" });
  await b.page.goto(boardUrl);
  await sleep(6000);
  const all = await issues();
  // The calendar shows Monday to Friday only: pick a card due on a weekday of the current month that is on
  // screen, and move it one weekday sideways in the same week.
  const month = isoDay(0).slice(0, 7);
  let card, r0;
  for (const i of all.filter((x) => x.target_date?.startsWith(month) && weekday(x))) {
    r0 = await rectOf(b.page, i.name);
    if (r0) {
      card = i;
      break;
    }
  }
  if (!card) throw new Error("calendar: no work item due on a weekday of this month is on screen");
  const due = new Date(`${card.target_date}T00:00:00Z`);
  const newDate = new Date(due.getTime() + (due.getUTCDay() === 5 ? -1 : 1) * 86400000).toISOString().slice(0, 10);
  await patch(card.id, { target_date: newDate });
  const s = await until(async () => {
    const r = await rectOf(b.page, card.name);
    return r && r0 && (r.x !== r0.x || r.y !== r0.y);
  });
  record(
    "calendar",
    "calendar layout: card moves to its new day",
    ok(s),
    `${fmt(s)} (${card.target_date} -> ${newDate})`
  );
  await b.page.screenshot({ path: `${OUT}/smoke-calendar-B.png` });
  await patch(card.id, { target_date: card.target_date });
}

// S5 gantt: highlight + hold while dragging
if (want("gantt")) {
  await setLayout(b.context, { layout: "gantt_chart", group_by: null, sub_group_by: null });
  await b.page.goto(boardUrl);
  await sleep(7000);
  const all = await issues();
  const card =
    all.find((i) => i.start_date && i.target_date && i.name === "Test work item 01") ??
    all.find((i) => i.start_date && i.target_date);
  const highlighted = () => b.page.evaluate(() => document.querySelectorAll(".lantabura-remote-highlight").length);
  const nameVisible = (name) => has(b.page, name);
  record("gantt-visible", "gantt layout renders the bar", await nameVisible(card.name), card.name);
  await patch(card.id, { priority: "urgent", name: `${card.name} *` });
  const sName = await until(() => nameVisible(`${card.name} *`));
  // the class lives 1.5 s: poll fast right after the change
  record("gantt-update", "gantt layout: remote rename shows up", ok(sName), fmt(sName));
  await patch(card.id, { name: card.name });
  let sawHighlight = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 5000 && !sawHighlight) {
    sawHighlight = (await highlighted()) > 0;
    await sleep(100);
  }
  record("gantt-highlight", "gantt layout: remote change gets the highlight class", sawHighlight);
  await b.page.screenshot({ path: `${OUT}/smoke-gantt-B.png` });

  // hold while dragging: mouse down on the bar, A renames, nothing changes in B until the drop
  await sleep(3000);
  const bar = await b.page.evaluate((name) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === name && e.closest("[id^=gantt-block-]")
    );
    const r = el?.closest("[id^=gantt-block-]")?.getBoundingClientRect();
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  }, card.name);
  if (!bar) record("gantt-hold", "hold while dragging a bar", false, "bar not found");
  else {
    await b.page.mouse.move(bar.x, bar.y);
    await b.page.mouse.down();
    await b.page.mouse.move(bar.x + 10, bar.y, { steps: 3 });
    await patch(card.id, { name: `${card.name} held` });
    await sleep(3500);
    const during = await nameVisible(`${card.name} held`);
    await b.page.mouse.move(bar.x, bar.y, { steps: 3 }); // back to where it started: no date change
    await b.page.mouse.up();
    const sAfter = await until(() => nameVisible(`${card.name} held`), 9000);
    record(
      "gantt-hold",
      "gantt: remote rename waits while the bar is dragged, applies after the drop",
      !during && sAfter !== null,
      `during drag shown: ${during}; after drop ${fmt(sAfter)}`
    );
    await patch(card.id, { name: card.name });
  }
  await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
}

// S6 guest
if (want("guest")) {
  const members = await api(a.context, "GET", `${base}/members/`);
  const c = await login(browser, "c");
  const meC = await api(c.context, "GET", `/api/users/me/`);
  const mc = members.find((m) => m.member === meC.id);
  // guests only see their own work items unless the project lets them see everything
  await api(a.context, "PATCH", `${base}/`.replace(/\/$/, "") + "/", { guest_view_all_features: true });
  await api(a.context, "PATCH", `${base}/members/${mc.id}/`, { role: 5 });
  const cErrors = [];
  c.page.on("pageerror", (e) => {
    if (!isIgnoredConsole(String(e))) cErrors.push(String(e).slice(0, 160));
  });
  c.page.on("console", (m) => {
    if (m.type() === "error" && !isIgnoredConsole(m.text())) cErrors.push(m.text().slice(0, 160));
  });
  await setLayout(c.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
  await c.page.goto(boardUrl);
  await c.page.waitForTimeout(6000);
  const target = (await issues()).find((i) => i.name === "Test work item 02");
  const sees = await has(c.page, target.name);
  await patch(target.id, { name: `${target.name} g` });
  const s = await until(() => has(c.page, `${target.name} g`));
  record(
    "guest",
    "guest user: board loads and follows a remote change",
    sees && ok(s) && cErrors.length === 0,
    `${fmt(s)}, saw card at load: ${sees}, errors: ${cErrors.length} ${cErrors[0] ?? ""}`
  );
  await c.page.screenshot({ path: `${OUT}/smoke-guest-C.png` });
  await patch(target.id, { name: target.name });
  await api(a.context, "PATCH", `${base}/members/${mc.id}/`, { role: 15 });
  await api(a.context, "PATCH", `${base}/`, { guest_view_all_features: false });
}

// S7 group counts when pages are not loaded
if (want("counts")) {
  const states = await api(a.context, "GET", `${base}/states/`);
  const backlog = states.find((x) => x.name === "Backlog"),
    todo = states.find((x) => x.name === "Todo");
  const created = [];
  const existing = (await issues())
    .filter((i) => /^Bulk \d+$/.test(i.name))
    .toSorted((x, y) => Number(x.name.slice(5)) - Number(y.name.slice(5)));
  if (existing.length >= 60) created.push(...existing);
  else
    for (let n = 1; n <= 60; n++)
      created.push(await api(a.context, "POST", `${base}/issues/`, { name: `Bulk ${n}`, state_id: backlog.id }));
  await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
  const perPage1 = [];
  b.page.on("request", (r) => {
    if (r.method() === "GET" && /per_page=1(&|$)/.test(r.url())) perPage1.push(r.url());
  });
  await b.page.goto(boardUrl);
  await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
  await sleep(5000);
  const headerCount = (name) =>
    b.page.evaluate((name) => {
      const el = [...document.querySelectorAll("*")].find(
        (e) => e.children.length === 0 && e.textContent?.trim() === name
      );
      const n = el?.nextElementSibling?.textContent?.trim();
      return n === undefined ? null : Number(n);
    }, name);
  const b0 = await headerCount("Backlog"),
    t0 = await headerCount("Todo");
  const loaded = await b.page.evaluate(
    () =>
      [...document.querySelectorAll("*")].filter(
        (e) => e.children.length === 0 && /^Bulk \d+$/.test(e.textContent?.trim() ?? "")
      ).length
  );
  // move a work item of the last page (the newest ones sort last, on a page the board has not loaded) to Todo
  await patch(created[Number(process.env.MOVE ?? 57)].id, { state_id: todo.id });
  const s1 = await until(
    async () => (await headerCount("Backlog")) === b0 - 1 && (await headerCount("Todo")) === t0 + 1,
    10000
  );
  record(
    "counts-move",
    "column counts after a work item of an unloaded page moves to another column",
    s1 !== null && s1 <= 5,
    `Backlog ${b0} -> ${await headerCount("Backlog")}, Todo ${t0} -> ${await headerCount("Todo")} (${fmt(s1)}; ${loaded} Bulk cards rendered)`
  );
  await api(a.context, "DELETE", `${base}/issues/${created[Number(process.env.MOVE ?? 57) + 1].id}/`);
  const s2 = await until(async () => (await headerCount("Backlog")) === b0 - 2, 10000);
  record(
    "counts-delete",
    "column count after an unloaded work item is deleted",
    s2 !== null && s2 <= 5,
    `Backlog -> ${await headerCount("Backlog")} (${fmt(s2)})`
  );
  record(
    "counts-request",
    "the recount is a small grouped request (per_page=1)",
    perPage1.length >= 1 && perPage1.length <= 4,
    `${perPage1.length} request(s)`
  );
  await b.page.screenshot({ path: `${OUT}/smoke-counts-B.png` });
}

record(
  "smoke-console",
  "no console errors on B (React #418 on load excluded: it is in lb.2 too)",
  errors.length === 0,
  errors.slice(0, 3).join(" || ")
);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
