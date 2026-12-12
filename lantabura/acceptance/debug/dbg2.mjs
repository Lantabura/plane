/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, boardUrl, sleep, useProject } from "../lib.mjs";
const browser = await launch();
const b = await login(browser, "b");
await useProject(b.context);
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(3000);
console.log(
  await b.page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((e) => e.children.length === 0 && /TmpX/.test(e.textContent || ""))
      .map((e) => e.textContent)
  )
);
await browser.close();
