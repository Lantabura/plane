/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, setLayout, boardUrl, WS, P, sleep, useProject, OUT } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;
const b = await login(browser, "b");
await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null });
b.page.on("request", (r) => {
  if (r.method() === "GET" && /states|realtime/.test(r.url()))
    console.log(Date.now() % 100000, "B GET", r.url().replace(/.*\/\/[^/]+/, ""));
});
b.page.on("console", (m) => console.log("B console", m.type(), m.text().slice(0, 200)));
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(4000);
console.log(Date.now() % 100000, "creating");
await api(a.context, "POST", `${base}/states/`, { name: `TmpX`, color: "#888888", group: "unstarted" });
await sleep(5000);
await b.page.screenshot({ path: `${OUT}/dbg.png` });
console.log(
  await b.page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((e) => e.children.length === 0 && /TmpX|Backlog|In Review/.test(e.textContent || ""))
      .map((e) => e.textContent)
  )
);
await browser.close();
