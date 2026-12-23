/* oxlint-disable eslint/no-await-in-loop -- sequential browser script: awaits in loops are the point */
// The "..." menu of a work item in each layout: Edit and Make a copy must save (upstream v1.5.1 lost the submit when
// the modal was opened from a card, see issue-modal/modal.tsx in upstream-touchpoints.yml), and Delete must delete.
// A copy is the first of its list or column, whatever the sorting.
import { launch, login, api, useProject, setLayout, LIST_DEFAULT, isIgnoredConsole } from "./lib.mjs";
import { WS, P, BASE, OUT, isoDay, networkQuiet, sleep } from "./lib.mjs";

const rnd = Math.random().toString(36).slice(2, 6);
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const page = a.page;
page.setDefaultTimeout(10000);
const base = `/api/workspaces/${WS}/projects/${P}`;
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 200)));
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e.stack ?? e).slice(0, 300)}`));

const poll = async (fn, ms = 10000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  return null;
};
const created = new Set();
const get = (id) => api(a.context, "GET", `${base}/issues/${id}/`).catch(() => null);
const NAME = '[role="dialog"] input[name="name"]';

/** Opens the menu of the work item `name` and picks the item matching `re`. */
const pick = async (name, re) => {
  const label = page.getByText(name, { exact: true }).first();
  await label.scrollIntoViewIfNeeded();
  await label.hover();
  // the closest ancestor of the title that shows a menu button is the card or the row; a list row holds a hidden one
  // for small screens closer to the title
  const button = await poll(async () => {
    const rows = label.locator('xpath=ancestor::*[.//*[@aria-haspopup="menu"]]');
    for (let i = (await rows.count()) - 1; i >= 0; i--) {
      const shown = rows.nth(i).locator('[aria-haspopup="menu"]').filter({ visible: true });
      if (await shown.count()) return shown.last();
    }
    return null;
  });
  await button.click();
  await page.getByRole("menuitem", { name: re }).first().click();
};
/** Renames in the open modal, saves, and returns the answer of the API (null when nothing was sent). */
const save = async (name, method) => {
  await page.waitForSelector(NAME);
  // the description is fetched after the modal opens, and the form is filled again with it
  await networkQuiet(page);
  await page.fill(NAME, name);
  const answer = page.waitForResponse(
    (r) => r.request().method() === method && /\/issues\/([0-9a-f-]{36}\/)?$/.test(new URL(r.url()).pathname),
    { timeout: 10000 }
  );
  const sent = answer.then(
    (r) => (r.ok() ? r : null),
    () => null
  );
  await page.locator('[role="dialog"] button[type="submit"]').last().click();
  const response = await sent;
  const closed = await poll(async () => (await page.locator(NAME).count()) === 0, 5000);
  return { response, closed };
};

const LAYOUTS = {
  kanban: { layout: "kanban", group_by: "state", order_by: "-created_at" },
  list: { layout: "list", order_by: "-created_at" },
  calendar: { layout: "calendar", calendar: { layout: "month", show_weekends: true } },
  spreadsheet: { layout: "spreadsheet", order_by: "-created_at" },
};
for (const [layout, display] of Object.entries(LAYOUTS)) {
  try {
    const name = `R8 ${layout} ${rnd}`;
    const issue = await api(a.context, "POST", `${base}/issues/`, {
      name,
      priority: "high",
      description_html: `<p>Text ${rnd}</p>`,
      start_date: isoDay(0),
      target_date: isoDay(0),
    });
    created.add(issue.id);
    await setLayout(a.context, display);
    await page.goto(`${BASE}/${WS}/projects/${P}/issues/`).catch(() => {});
    await page.getByText(name, { exact: true }).first().waitFor();
    await networkQuiet(page);

    await pick(name, /^Edit$/);
    const edited = `${name} edited`;
    const edit = await save(edited, "PATCH");
    const after = await get(issue.id);
    const shown = await poll(() => page.getByText(edited, { exact: true }).count(), 5000);
    record(
      `${layout}-edit`,
      `${layout}: Edit saves the new name and keeps the description, the modal closes`,
      edit.response && edit.closed && shown && after?.name === edited && after.description_html.includes(rnd),
      `${edit.response ? "saved" : "NOTHING SENT"}, name ${JSON.stringify(after?.name)}`
    );
    if (!edit.closed) throw new Error("the modal is still open");

    await pick(edited, /^(Make a copy|Buat salinan)$/);
    await page.waitForSelector(NAME);
    const offered = await page.inputValue(NAME);
    const copyName = `${name} copy`;
    const copy = await save(copyName, "POST");
    const made = copy.response ? await copy.response.json() : null;
    if (made?.id) created.add(made.id);
    const full = made?.id ? await get(made.id) : null;
    record(
      `${layout}-copy`,
      `${layout}: Make a copy creates a second work item with the same priority and description`,
      copy.closed &&
        offered === `${edited} (copy)` &&
        full?.id !== issue.id &&
        full?.name === copyName &&
        full.priority === "high" &&
        full.description_html.includes(rnd) &&
        (await get(issue.id))?.name === edited,
      `${made ? "created" : "NOTHING SENT"}, offered ${JSON.stringify(offered)}`
    );
    if (!copy.closed) throw new Error("the modal is still open");
  } catch (error) {
    record(`${layout}-run`, `${layout}: the checks ran to the end`, false, String(error).split("\n")[0].slice(0, 200));
    await page.screenshot({ path: `${OUT}/r8-${layout}.png` }).catch(() => {});
  }
}

/** Is the work item the first of its column (kanban) or group (list)? The ids are `issue_<work item>_<group>`. */
const isFirst = (id) =>
  page.evaluate((issueId) => {
    const own = document.querySelector(`[id^="issue_${issueId}_"]`);
    if (!own) return false;
    const group = own.id.slice(`issue_${issueId}`.length);
    const others = [...document.querySelectorAll(`[id^="issue_"][id$="${group}"]`)].filter((el) => el !== own);
    return others.length > 0 && others.every((el) => el.getBoundingClientRect().top > own.getBoundingClientRect().top);
  }, id);
/**
 * Before the browser leaves the page: Firefox logs "uncaught exception: undefined" when an app page is left within
 * about 3 s of its load (lb.6 does it too), which says nothing about the copies.
 */
const settle = () => networkQuiet(page, { quietMs: 2000 });
/** To another page and back inside the app: the list comes from the server again. */
const leaveAndReturn = async () => {
  // by its text: the name of the project links to its work items too, and a click on it folds the menu
  await page
    .locator(`a[href*="/projects/${P}/cycles"]`, { hasText: /^Cycles?$/ })
    .first()
    .click();
  await page.waitForURL(/\/cycles/);
  await networkQuiet(page);
  await page
    .locator(`a[href*="/projects/${P}/issues"]`, { hasText: /^Work items?$/ })
    .first()
    .click();
  await page.waitForURL(/\/issues/);
};
// no priority and no dates: in most of these sortings the server puts such a copy last
const SORTS = ["sort_order", "created_at", "-created_at", "-updated_at", "priority", "target_date"];
const todo = (await api(a.context, "GET", `${base}/states/`)).find((s) => s.name === "Todo").id;
for (const layout of ["list", "kanban"]) {
  for (const sort of SORTS) {
    const id = `top-${layout}-${sort}`;
    const what = `${layout} sorted by ${sort}: a copy is the first and stays there when the list is loaded again`;
    try {
      const name = `R8 ${layout} ${sort} ${rnd}`;
      const issue = await api(a.context, "POST", `${base}/issues/`, { name, priority: "none", state_id: todo });
      created.add(issue.id);
      await setLayout(a.context, { layout, group_by: "state", order_by: sort });
      await page.goto(`${BASE}/${WS}/projects/${P}/issues/`).catch(() => {});
      // the rows out of view are empty boxes until they are scrolled to
      const row = page.locator(`[id^="issue_${issue.id}_"]`).first();
      await row.waitFor({ state: "attached" });
      await networkQuiet(page);
      await row.scrollIntoViewIfNeeded();
      await pick(name, /^(Make a copy|Buat salinan)$/);
      const copy = await save(`${name} copy`, "POST");
      const made = copy.response ? await copy.response.json() : null;
      if (made?.id) created.add(made.id);
      const atOnce = made && (await poll(() => isFirst(made.id), 5000));
      await networkQuiet(page);
      await leaveAndReturn();
      await page.locator(`[id^="issue_${made.id}_"]`).first().waitFor({ state: "attached" });
      const later = made && (await poll(() => isFirst(made.id), 5000));
      await settle();
      let reloaded = "not asked";
      if (sort === "sort_order") {
        await page.reload();
        await page.locator(`[id^="issue_${made.id}_"]`).first().waitFor({ state: "attached" });
        reloaded = await poll(() => isFirst(made.id), 5000);
        await settle();
      }
      record(id, what, atOnce && later && reloaded, `at once ${!!atOnce}, loaded again ${!!later}, reload ${reloaded}`);
    } catch (error) {
      record(id, what, false, String(error).split("\n")[0].slice(0, 200));
      await page.screenshot({ path: `${OUT}/r8-${id}.png` }).catch(() => {});
    }
  }
}

// a column with more work items than one page: loaded again, the server has the copy on a later page
try {
  const make = (n) => api(a.context, "POST", `${base}/issues/`, { name: `R8 page ${n} ${rnd}`, state_id: todo });
  for (let n = 0; n < 60; n += 10)
    for (const issue of await Promise.all(Array.from({ length: 10 }, (_, i) => make(n + i)))) created.add(issue.id);
  await setLayout(a.context, { layout: "kanban", group_by: "state", order_by: "created_at" });
  await page.goto(`${BASE}/${WS}/projects/${P}/issues/`).catch(() => {});
  const oldest = "Test work item 07"; // of the seed, in Todo
  await page.getByText(oldest, { exact: true }).first().waitFor();
  await networkQuiet(page);
  await pick(oldest, /^(Make a copy|Buat salinan)$/);
  const name = `R8 later page ${rnd} copy`;
  const copy = await save(name, "POST");
  const made = await copy.response.json();
  created.add(made.id);
  const atOnce = await poll(() => isFirst(made.id), 5000);
  await networkQuiet(page);
  await leaveAndReturn();
  const later = await poll(() => isFirst(made.id), 10000);
  await networkQuiet(page);
  record(
    "top-later-page",
    "a copy in a column of more than one page is the first, also when the board is loaded again",
    atOnce && later && (await isFirst(made.id)),
    `at once ${!!atOnce}, loaded again ${!!later}`
  );
} catch (error) {
  record(
    "top-later-page",
    "a copy in a column of more than one page",
    false,
    String(error).split("\n")[0].slice(0, 200)
  );
  await page.screenshot({ path: `${OUT}/r8-top-later-page.png` }).catch(() => {});
}

try {
  const name = `R8 delete ${rnd}`;
  const issue = await api(a.context, "POST", `${base}/issues/`, { name });
  created.add(issue.id);
  await setLayout(a.context, LAYOUTS.kanban);
  await page.goto(`${BASE}/${WS}/projects/${P}/issues/`).catch(() => {});
  await page.getByText(name, { exact: true }).first().waitFor();
  await networkQuiet(page);
  await pick(name, /^(Delete|Hapus)$/);
  await page
    .locator('[role="dialog"], [role="alertdialog"]')
    .getByRole("button", { name: /^(Delete|Hapus)$/ })
    .click();
  const list = async () => {
    const all = await api(a.context, "GET", `${base}/issues/`);
    return (Array.isArray(all) ? all : (all.results ?? [])).map((x) => x.id);
  };
  record("delete", "kanban: Delete deletes the work item", await poll(async () => !(await list()).includes(issue.id)));
} catch (error) {
  record("delete", "kanban: Delete deletes the work item", false, String(error).split("\n")[0].slice(0, 200));
}

const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors", relevant.length === 0, relevant.slice(0, 3).join(" || "));
const ids = [...created];
while (ids.length)
  await Promise.all(ids.splice(0, 10).map((id) => api(a.context, "DELETE", `${base}/issues/${id}/`).catch(() => {})));
await setLayout(a.context, LIST_DEFAULT).catch(() => {});
console.log(JSON.stringify(results));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
