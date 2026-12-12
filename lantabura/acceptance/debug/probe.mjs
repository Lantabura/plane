/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, WS, useProject, OUT } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
console.log("A url", a.page.url());
const projects = await api(a.context, "GET", `/api/workspaces/${WS}/projects/`);
console.log(JSON.stringify(projects.map?.((p) => ({ id: p.id, name: p.name })) ?? projects).slice(0, 500));
await a.page.screenshot({ path: `${OUT}/probe.png` });
await browser.close();
