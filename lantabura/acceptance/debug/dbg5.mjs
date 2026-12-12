/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, WS, P, useProject } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const list = (await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/v2/issues/?per_page=100`)).results;
console.log(
  "total",
  list.length,
  "nocycle",
  list.filter((i) => !i.cycle_id).length,
  "nomodule",
  list.filter((i) => (i.module_ids ?? []).length === 0).length,
  "neither",
  list.filter((i) => !i.cycle_id && (i.module_ids ?? []).length === 0).length,
  "nolabel",
  list.filter((i) => (i.label_ids ?? []).length === 0).length,
  "noassignee",
  list.filter((i) => (i.assignee_ids ?? []).length === 0).length
);
await browser.close();
