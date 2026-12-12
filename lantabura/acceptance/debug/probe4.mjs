/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, WS, P, useProject } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;
const members = await api(a.context, "GET", `${base}/members/`);
console.log(members.map((m) => `${m.member}:${m.role}:${m.member__display_name ?? m.member?.display_name}`));
const labels = await api(a.context, "GET", `${base}/issue-labels/`);
console.log(labels.map((l) => l.name));
const cycles = await api(a.context, "GET", `${base}/cycles/`);
console.log(cycles.map((c) => `${c.name}:${c.id}`));
const mods = await api(a.context, "GET", `${base}/modules/`);
console.log(mods.map((c) => `${c.name}:${c.id}`));
const me = await api(a.context, "GET", `/api/users/me/`);
console.log(me.id, me.display_name);
await browser.close();
