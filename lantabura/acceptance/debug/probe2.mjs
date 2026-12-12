/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, WS, useProject, BASE, OUT } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const b = await login(browser, "b");
const states = await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/states/`);
console.log(states.map((s) => `${s.name}:${s.group}:${s.id}`));
const issues = await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/v2/issues/?per_page=5`);
console.log(
  issues.results.length,
  issues.results.slice(0, 3).map((i) => ({ id: i.id, name: i.name, state: i.state_id }))
);
await b.page.goto(`${BASE}/${WS}/projects/${P}/issues/`);
await b.page.waitForTimeout(5000);
await b.page.screenshot({ path: `${OUT}/probe-b.png` });
console.log(await b.page.evaluate(() => document.body.innerText.slice(0, 600)));
await browser.close();
