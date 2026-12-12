/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, setLayout, boardUrl, useProject, WS, P, OUT, sleep } from "./lib.mjs";
const TAG = process.env.TAG ?? "before";
const NAME = process.env.STATE ?? "QA";
const CARD = process.env.CARD ?? "Test work item 06";
const browser = await launch();
const a = await login(browser, "a");
const b = await login(browser, "b");
await useProject(a.context);
await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null });
const logs = [];
b.page.on("console", (m) => {
  if (m.type() === "error") logs.push(m.text());
});
await b.page.goto(boardUrl);
await b.page.getByText(CARD, { exact: true }).first().waitFor();
await sleep(4000); // let the SSE connection come up

const state = await api(a.context, "POST", `/api/workspaces/${WS}/projects/${P}/states/`, {
  name: NAME,
  color: "#e5484d",
  group: "started",
});
const list = await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/v2/issues/?per_page=100`);
const issue = list.results.find((i) => i.name === CARD);
const t0 = Date.now();
await api(a.context, "PATCH", `/api/workspaces/${WS}/projects/${P}/issues/${issue.id}/`, { state_id: state.id });
console.log(`A moved "${CARD}" into new state "${NAME}" (${state.id})`);

// is the QA column on B's board, with the card in it?
const probe = () =>
  b.page.evaluate(
    ({ NAME, CARD }) => {
      const headers = [...document.querySelectorAll("*")].filter(
        (e) => e.children.length === 0 && e.textContent?.trim() === NAME
      );
      const cardEls = [...document.querySelectorAll("*")].filter(
        (e) => e.children.length === 0 && e.textContent?.trim() === CARD
      );
      return { columnHeaders: headers.length, cardOccurrences: cardEls.length };
    },
    { NAME, CARD }
  );
let seen;
for (let i = 0; i < 24; i++) {
  await sleep(500);
  seen = await probe();
  if (seen.columnHeaders > 0) break;
}
console.log(`B after ${((Date.now() - t0) / 1000).toFixed(1)} s:`, seen);
await sleep(3000);
console.log("B after +3 s more:", await probe());
await b.page.screenshot({ path: `${OUT}/${TAG}-B-live.png` });
console.log("B console errors:", logs.slice(0, 5));
await b.page.reload();
await b.page
  .getByText(NAME, { exact: true })
  .first()
  .waitFor({ timeout: 20000 })
  .catch(() => {});
await sleep(2000);
console.log("B after reload:", await probe());
await b.page.screenshot({ path: `${OUT}/${TAG}-B-reload.png` });
await browser.close();
