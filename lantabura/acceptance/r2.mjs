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
const rnd = Math.random().toString(36).slice(2, 6);
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};

const browser = await launch();
const a = await login(browser, "a");
const b = await login(browser, "b");
await useProject(a.context);
base = `/api/workspaces/${WS}/projects/${P}`;
const consoleErrors = [];
const requests = [];
const watch = (page, who) => {
  page.on("console", (m) => {
    // filtered before the prefix, so that the anchored patterns of isIgnoredConsole match
    if (m.type() === "error" && !isIgnoredConsole(m.text())) consoleErrors.push(`${who}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${who} pageerror: ${String(e).slice(0, 200)}`));
  page.on("request", (r) => {
    if (r.method() === "GET") requests.push({ t: Date.now(), url: r.url(), who });
  });
};
watch(b.page, "B");

// ---- helpers on B's page ----
const count = (page, text) =>
  page.evaluate(
    (text) =>
      [...document.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent?.trim() === text)
        .length,
    text
  );
const cardText = (page, title) =>
  page.evaluate((title) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === title
    );
    return el?.closest("a")?.innerText ?? null;
  }, title);
const headerX = (page, text) =>
  page.evaluate((text) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === text
    );
    return el ? Math.round(el.getBoundingClientRect().x) : null;
  }, text);
const headerColor = (page, text) =>
  page.evaluate((text) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === text
    );
    const svg = el?.parentElement?.parentElement?.querySelector("svg");
    return svg?.querySelector("[stroke],[fill]")?.getAttribute("stroke") ?? null;
  }, text);
/** polls until pred() is truthy; returns seconds or null */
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

const getIssue = async (name) => {
  const list = await api(a.context, "GET", `${base}/v2/issues/?per_page=100`);
  return list.results.find((i) => i.name === name);
};
const scrollRight = () =>
  b.page.evaluate(() =>
    document.querySelectorAll("*").forEach((e) => {
      if (e.scrollWidth > e.clientWidth + 50 && getComputedStyle(e).overflowX !== "visible")
        e.scrollLeft = e.scrollWidth;
    })
  );
const used = new Set();
/**
 * A work item that is on B's board right now, emptied of labels, assignees, cycle and modules, so that earlier
 * runs on the same database cannot get in the way. (A new item would sit at the bottom of its column, out of
 * sight on a board that renders cards lazily.)
 */
const pick = async () => {
  const list = (await api(a.context, "GET", `${base}/v2/issues/?per_page=100`)).results;
  for (const i of list) {
    if (used.has(i.id) || /^QA|^Bulk/.test(i.name) || (await cardText(b.page, i.name)) === null) continue;
    used.add(i.id);
    if (i.cycle_id) await api(a.context, "DELETE", `${base}/cycles/${i.cycle_id}/cycle-issues/${i.id}/`);
    for (const m of i.module_ids ?? []) await api(a.context, "DELETE", `${base}/modules/${m}/issues/${i.id}/`);
    await api(a.context, "PATCH", `${base}/issues/${i.id}/`, { label_ids: [], assignee_ids: [] });
    await sleep(3000); // B shows the emptied card before the check changes it again
    return i;
  }
  throw new Error("no work item on screen to use");
};
const states = () => api(a.context, "GET", `${base}/states/`);
const gotoBoard = async (page = b.page) => {
  await page.goto(boardUrl);
  await page.getByText("Test work item 01", { exact: true }).first().waitFor({ timeout: 30000 });
  await sleep(3500); // SSE up
};
const want = (id) => !ONLY || ONLY.includes(id);

await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
await gotoBoard();

let qa;
if (want("1")) {
  const NAME = `QA ${rnd}`;
  const card = "Test work item 07";
  qa = await api(a.context, "POST", `${base}/states/`, { name: NAME, color: "#e5484d", group: "started" });
  const issue = await getIssue(card);
  await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, { state_id: qa.id });
  // a column far to the right is only rendered once scrolled into view
  const s = await until(async () => {
    await scrollRight();
    return (await count(b.page, NAME)) > 0 && ((await cardText(b.page, card)) ?? "").includes(NAME);
  });
  record("1", "new state with a card moved into it: column and card appear", ok(s), fmt(s));
  await b.page.screenshot({ path: `${OUT}/after-1-new-state-B.png` });
  await b.page.evaluate(() =>
    document.querySelectorAll("*").forEach((e) => {
      e.scrollLeft = 0;
    })
  );

  // 2: rename, color, order, delete an empty state
  const colorBefore = await headerColor(b.page, NAME);
  await api(a.context, "PATCH", `${base}/states/${qa.id}/`, { name: `${NAME} renamed` });
  const sRename = await until(async () => (await count(b.page, `${NAME} renamed`)) > 0);
  await api(a.context, "PATCH", `${base}/states/${qa.id}/`, { color: "#00aa44" });
  const sColor = await until(async () => (await headerColor(b.page, `${NAME} renamed`)) !== colorBefore);
  const xBefore = await headerX(b.page, `${NAME} renamed`);
  const all = await states();
  const minSeq = Math.min(...all.map((x) => x.sequence));
  await api(a.context, "PATCH", `${base}/states/${qa.id}/`, { sequence: minSeq - 1000 });
  const sOrder = await until(async () => {
    const x = await headerX(b.page, `${NAME} renamed`);
    return x !== null && xBefore !== null && x < xBefore;
  });
  const tmp = await api(a.context, "POST", `${base}/states/`, {
    name: `Tmp ${rnd}`,
    color: "#888888",
    group: "unstarted",
  });
  const sTmp = await until(async () => (await count(b.page, `Tmp ${rnd}`)) > 0);
  await api(a.context, "DELETE", `${base}/states/${tmp.id}/`);
  const sDel = await until(async () => (await count(b.page, `Tmp ${rnd}`)) === 0);
  record(
    "2",
    "state rename / color / order / delete empty state",
    ok(sRename) && ok(sColor) && ok(sOrder) && ok(sTmp) && ok(sDel),
    `rename ${fmt(sRename)}, color ${fmt(sColor)}, order ${fmt(sOrder)}, create-empty ${fmt(sTmp)}, delete ${fmt(sDel)}`
  );
  await b.page.screenshot({ path: `${OUT}/after-2-state-edits-B.png` });
  // put the card back so later checks keep their layout
  await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, { state_id: all.find((x) => x.name === "Todo").id });
  await sleep(2000);
}

if (want("3")) {
  const LBL = `lbl-${rnd}`;
  const issue = await pick();
  const card = issue.name;
  const label = await api(a.context, "POST", `${base}/issue-labels/`, { name: LBL, color: "#7c3aed" });
  // a card with one label shows its name, with two only "2 label": start from none
  await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, { label_ids: [] });
  await sleep(3000);
  await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, { label_ids: [label.id] });
  const s = await until(async () => ((await cardText(b.page, card)) ?? "").includes(LBL));
  record(
    "3a",
    "new label attached to a card shows its chip",
    ok(s),
    fmt(s) + (ok(s) ? "" : " | card: " + JSON.stringify(await cardText(b.page, card)))
  );
  await b.page.screenshot({ path: `${OUT}/after-3-label-B.png` });

  await setLayout(b.context, { layout: "kanban", group_by: "labels", sub_group_by: null, show_empty_groups: true });
  await gotoBoard();
  const LBL2 = `lbg-${rnd}`;
  const issue2 = await pick();
  const card2 = issue2.name;
  const label2 = await api(a.context, "POST", `${base}/issue-labels/`, { name: LBL2, color: "#0891b2" });
  await api(a.context, "PATCH", `${base}/issues/${issue2.id}/`, { label_ids: [label2.id] });
  // the new column sits at the far right and is only rendered once scrolled into view
  const s2 = await until(async () => {
    await scrollRight();
    return (await count(b.page, LBL2)) > 0 && ((await cardText(b.page, card2)) ?? "").includes(LBL2);
  });
  record(
    "3b",
    "new label on a card, board grouped by label: column and card appear",
    ok(s2),
    fmt(s2) +
      (ok(s2) ? "" : ` | header ${await count(b.page, LBL2)} card ${JSON.stringify(await cardText(b.page, card2))}`)
  );
  await b.page.screenshot({ path: `${OUT}/after-3-group-by-label-B.png` });
  await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
  await gotoBoard();
}

if (want("4")) {
  const CYC = `Cyc ${rnd}`,
    CYC2 = `Cy2 ${rnd}`,
    MOD = `Mod ${rnd}`,
    MOD2 = `Mo2 ${rnd}`;
  const issue = await pick();
  const card = issue.name;
  const dates = { start_date: isoDay(2), end_date: isoDay(16) };
  const cyc = await api(a.context, "POST", `${base}/cycles/`, { name: CYC, project_id: P, ...dates });
  const mod = await api(a.context, "POST", `${base}/modules/`, { name: MOD, project_id: P });
  await api(a.context, "POST", `${base}/cycles/${cyc.id}/cycle-issues/`, { issues: [issue.id] });
  await api(a.context, "POST", `${base}/modules/${mod.id}/issues/`, { issues: [issue.id] });
  const s = await until(async () => {
    const t = (await cardText(b.page, card)) ?? "";
    return t.includes(CYC) && t.includes(MOD);
  });
  record("4a", "new cycle and module attached to a card: names on B's card", ok(s), fmt(s));
  await b.page.screenshot({ path: `${OUT}/after-4-cycle-module-B.png` });

  // dropdowns list the not yet attached ones too
  await api(a.context, "POST", `${base}/cycles/`, {
    name: CYC2,
    project_id: P,
    start_date: isoDay(30),
    end_date: isoDay(44),
  });
  await api(a.context, "POST", `${base}/modules/`, { name: MOD2, project_id: P });
  await sleep(2500);
  const open = async (chip, option) => {
    await b.page.evaluate((chip) => {
      const el = [...document.querySelectorAll("*")].find(
        (e) => e.children.length === 0 && e.textContent?.trim() === chip
      );
      el?.click();
    }, chip);
    const s = await until(async () => (await b.page.getByText(option, { exact: true }).count()) > 0, 5000);
    await b.page.keyboard.press("Escape");
    await sleep(300);
    return s;
  };
  const sc = await open(CYC, CYC2);
  const sm = await open(MOD, MOD2);
  record(
    "4b",
    "new cycle and module are in B's dropdowns",
    sc !== null && sm !== null,
    `cycle ${fmt(sc)}, module ${fmt(sm)}`
  );
}

if (want("5")) {
  const members = await api(a.context, "GET", `${base}/members/`);
  const meB = await api(b.context, "GET", `/api/users/me/`);
  const other = members.find((m) => m.role === 15 && m.member !== meB.id);
  const issue = await pick();
  const card = issue.name;
  const info = await api(a.context, "GET", `/api/workspaces/${WS}/members/`);
  const otherName = info.find((m) => (m.member?.id ?? m.member) === other.member)?.member?.display_name ?? "C";
  await api(a.context, "DELETE", `${base}/members/${other.id}/`);
  await sleep(2500);
  await gotoBoard();
  await api(a.context, "POST", `${base}/members/`, { members: [{ member_id: other.member, role: 15 }] });
  await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, { assignee_ids: [other.member] });
  const initial = otherName.charAt(0).toUpperCase();
  const s = await until(async () =>
    b.page.evaluate(
      ({ card, initial }) => {
        const el = [...document.querySelectorAll("*")].find(
          (e) => e.children.length === 0 && e.textContent?.trim() === card
        );
        const a = el?.closest("a");
        return (
          !!a && [...a.querySelectorAll("*")].some((e) => e.children.length === 0 && e.textContent?.trim() === initial)
        );
      },
      { card, initial }
    )
  );
  record("5", `new project member assigned: avatar (${initial}) shows on B's card`, ok(s), fmt(s));
  await b.page.screenshot({ path: `${OUT}/after-5-member-B.png` });
}

if (want("7")) {
  const sp = await b.context.newPage();
  watch(sp, "B-settings");
  await sp.goto(`${BASE}/${WS}/settings/projects/${P}/states/`);
  await sp.getByText("Backlog", { exact: true }).first().waitFor({ timeout: 30000 });
  await sleep(3500);
  const N = `Set ${rnd}`;
  const st = await api(a.context, "POST", `${base}/states/`, { name: N, color: "#f59e0b", group: "unstarted" });
  const s1 = await until(async () => (await count(sp, N)) > 0);
  await api(a.context, "PATCH", `${base}/states/${st.id}/`, { name: `${N}!` });
  const s2 = await until(async () => (await count(sp, `${N}!`)) > 0);
  await api(a.context, "DELETE", `${base}/states/${st.id}/`);
  const s3 = await until(async () => (await count(sp, `${N}!`)) === 0);
  await sp.screenshot({ path: `${OUT}/after-7-settings-states-B.png` });
  record(
    "7a",
    "settings > States follow create / rename / delete",
    ok(s1) && ok(s2) && ok(s3),
    `${fmt(s1)}, ${fmt(s2)}, ${fmt(s3)}`
  );

  await sp.goto(`${BASE}/${WS}/settings/projects/${P}/labels/`);
  await sp.getByText("bug", { exact: true }).first().waitFor({ timeout: 30000 });
  await sleep(3500);
  const L = `SetL ${rnd}`;
  const lb = await api(a.context, "POST", `${base}/issue-labels/`, { name: L, color: "#ef4444" });
  const l1 = await until(async () => (await count(sp, L)) > 0);
  await api(a.context, "PATCH", `${base}/issue-labels/${lb.id}/`, { name: `${L}!` });
  const l2 = await until(async () => (await count(sp, `${L}!`)) > 0);
  await api(a.context, "DELETE", `${base}/issue-labels/${lb.id}/`);
  const l3 = await until(async () => (await count(sp, `${L}!`)) === 0);
  await sp.screenshot({ path: `${OUT}/after-7-settings-labels-B.png` });
  record(
    "7b",
    "settings > Labels follow create / rename / delete",
    ok(l1) && ok(l2) && ok(l3),
    `${fmt(l1)}, ${fmt(l2)}, ${fmt(l3)}`
  );
  await sp.close();
}

if (want("8")) {
  await gotoBoard();
  const burst = async (kind, rx, doOne) => {
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) {
      // oxlint-disable-next-line
      await doOne(i);
    }
    await sleep(4500);
    const n = requests.filter((r) => r.t >= t0 && r.who === "B" && rx.test(r.url)).length;
    record(
      `8-${kind}`,
      `10 rapid ${kind} changes: GET requests on B`,
      n <= 2,
      `${n} request(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s`
    );
  };
  const st = await api(a.context, "POST", `${base}/states/`, {
    name: `Rapid ${rnd}`,
    color: "#111111",
    group: "started",
  });
  await sleep(2500);
  await burst("state", /\/projects\/[^/]+\/states\/(\?|$)/, (i) =>
    api(a.context, "PATCH", `${base}/states/${st.id}/`, { name: `Rapid ${rnd} ${i}` })
  );
  const lb = await api(a.context, "POST", `${base}/issue-labels/`, { name: `Rl ${rnd}`, color: "#111111" });
  await sleep(2500);
  await burst("label", /\/issue-labels\/(\?|$)/, (i) =>
    api(a.context, "PATCH", `${base}/issue-labels/${lb.id}/`, { name: `Rl ${rnd} ${i}` })
  );
  const cy = await api(a.context, "POST", `${base}/cycles/`, {
    name: `Rc ${rnd}`,
    project_id: P,
    start_date: isoDay(60),
    end_date: isoDay(70),
  });
  await sleep(2500);
  await burst("cycle", /\/projects\/[^/]+\/cycles\/(\?|$)/, (i) =>
    api(a.context, "PATCH", `${base}/cycles/${cy.id}/`, { name: `Rc ${rnd} ${i}` })
  );
  const mo = await api(a.context, "POST", `${base}/modules/`, { name: `Rm ${rnd}`, project_id: P });
  await sleep(2500);
  await burst("module", /\/projects\/[^/]+\/modules\/(\?|$)/, (i) =>
    api(a.context, "PATCH", `${base}/modules/${mo.id}/`, { name: `Rm ${rnd} ${i}` })
  );
}

await sleep(1000);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("8-console", "no console errors on B", relevant.length === 0, relevant.slice(0, 3).join(" || "));
console.log(
  JSON.stringify(
    results.map((r) => ({ id: r.id, pass: r.pass })),
    null,
    0
  )
);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
