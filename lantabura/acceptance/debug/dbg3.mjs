/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, setLayout, boardUrl, WS, P, sleep, useProject } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;
const b = await login(browser, "b");
await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(4000);
const probe = () =>
  b.page.evaluate(() => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === "TmpX"
    );
    return el ? el.parentElement.parentElement.querySelector("svg, [style]")?.outerHTML.slice(0, 500) : "no TmpX";
  });
console.log(await probe());
const st = (await api(a.context, "GET", `${base}/states/`)).find((s) => s.name === "TmpX");
await api(a.context, "PATCH", `${base}/states/${st.id}/`, { color: process.env.COLOR });
await sleep(3500);
console.log(await probe());
await browser.close();
