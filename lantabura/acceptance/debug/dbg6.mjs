/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, WS, P, useProject } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const list = (await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/v2/issues/?per_page=100`)).results;
const h = {};
for (const i of list) h[(i.label_ids ?? []).length] = (h[(i.label_ids ?? []).length] ?? 0) + 1;
console.log(h);
await browser.close();
