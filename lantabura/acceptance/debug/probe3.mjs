/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, setLayout, boardUrl, useProject, OUT } from "../lib.mjs";
const browser = await launch();
const b = await login(browser, "b");
await useProject(b.context);
console.log(
  await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null }).then((r) =>
    JSON.stringify(r).slice(0, 300)
  )
);
await b.page.goto(boardUrl);
await b.page.waitForTimeout(5000);
await b.page.screenshot({ path: `${OUT}/probe-b.png` });
await browser.close();
