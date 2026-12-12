/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, boardUrl, useProject, sleep } from "./lib.mjs";
const browser = await launch();
const b = await login(browser, "b");
await useProject(b.context);
const errs = [];
b.page.on("pageerror", (e) => errs.push(String(e).slice(0, 60)));
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(4000);
console.log(process.env.LABEL, "pageerrors on load:", errs.length, errs[0] ?? "");
await browser.close();
