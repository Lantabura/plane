/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, setLayout, boardUrl, WS, P, sleep, useProject } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;
const b = await login(browser, "b");
await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
const t = () => Date.now() % 100000;
b.page.on("console", (m) => {
  if (/realtime/.test(m.text())) console.log(t(), "B console", m.type(), m.text().slice(0, 300));
});
b.page.on("request", (r) => {
  if (r.method() === "GET" && /issues|realtime/.test(r.url()) && !/events/.test(r.url()))
    console.log(
      t(),
      "B GET",
      r
        .url()
        .replace(/.*\/projects\/[^/]+/, "")
        .slice(0, 200)
    );
});
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(5000);
const states = await api(a.context, "GET", `${base}/states/`);
const todo = states.find((x) => x.name === "Todo");
const list = (await api(a.context, "GET", `${base}/v2/issues/?per_page=100`)).results;
const bulk = list
  .filter((i) => /^Bulk \d+$/.test(i.name))
  .toSorted((x, y) => Number(x.name.slice(5)) - Number(y.name.slice(5)));
console.log(t(), "moving", bulk[3].name);
await api(a.context, "PATCH", `${base}/issues/${bulk[3].id}/`, { state_id: todo.id });
await sleep(6000);
await browser.close();
