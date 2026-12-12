/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
import { launch, login, api, setLayout, boardUrl, WS, P, sleep, useProject, OUT } from "../lib.mjs";
const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const base = `/api/workspaces/${WS}/projects/${P}`;
const b = await login(browser, "b");
await setLayout(b.context, { layout: "kanban", group_by: "state", sub_group_by: null, show_empty_groups: true });
b.page.on("request", (r) => {
  if (r.method() === "GET" && /issue-labels|issues\/list|realtime/.test(r.url()))
    console.log(
      Date.now() % 100000,
      "B GET",
      r
        .url()
        .replace(/.*\/\/[^/]+/, "")
        .slice(0, 150)
    );
});
await b.page.goto(boardUrl);
await b.page.getByText("Test work item 01", { exact: true }).first().waitFor();
await sleep(4000);
const list = await api(a.context, "GET", `${base}/v2/issues/?per_page=100`);
const issue = list.results.filter((i) => (i.label_ids ?? []).length <= 1)[2];
console.log("card", issue.name);
console.log(Object.keys(issue).join(","), issue.label_ids, issue.labels);
console.log(
  "BEFORE",
  JSON.stringify(
    await (async () =>
      b.page.evaluate((name) => {
        const el = [...document.querySelectorAll("*")].find(
          (e) => e.children.length === 0 && e.textContent?.trim() === name
        );
        return el?.closest("a")?.innerText;
      }, issue.name))()
  )
);
const label = await api(a.context, "POST", `${base}/issue-labels/`, { name: "dbgN", color: "#7c3aed" });
const res = await api(a.context, "PATCH", `${base}/issues/${issue.id}/`, {
  label_ids: [...(issue.label_ids ?? []), label.id],
});
console.log("patched", JSON.stringify(res));
await sleep(5000);
const txt = (name) =>
  b.page.evaluate((name) => {
    const el = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.trim() === name
    );
    return el?.closest("a")?.innerText;
  }, name);
console.log("AFTER", JSON.stringify(await txt(issue.name)));
await b.page.screenshot({ path: `${OUT}/dbg4.png` });
await browser.close();
