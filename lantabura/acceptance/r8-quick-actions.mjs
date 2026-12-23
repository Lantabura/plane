/* oxlint-disable eslint/no-await-in-loop -- sequential browser script: awaits in loops are the point */
// The "..." menu of a work item in each layout: Edit and Make a copy must save (upstream v1.5.1 lost the submit when
// the modal was opened from a card, see issue-modal/modal.tsx in upstream-touchpoints.yml), and Delete must delete.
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
for (const id of created) await api(a.context, "DELETE", `${base}/issues/${id}/`).catch(() => {});
await setLayout(a.context, LIST_DEFAULT).catch(() => {});
console.log(JSON.stringify(results));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
