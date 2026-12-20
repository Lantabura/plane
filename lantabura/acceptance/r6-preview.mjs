/* oxlint-disable eslint/no-await-in-loop -- sequential browser script */
// lb.6 part C: the attachment preview (lightbox). A work item gets a PNG, a PDF, a text file and a ZIP through the
// API; the script clicks each one in the peek view and on the full work item page and checks what the lightbox
// shows, that no download starts, that Esc closes it (and leaves the peek open), and that the arrow keys walk
// through the attachments. Ids p1..p9.
import { launch, login, api, useProject, setLayout, isIgnoredConsole, WS, P, BASE, boardUrl, sleep } from "./lib.mjs";

const rnd = Math.random().toString(36).slice(2, 6);
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};

const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const page = a.page;
const base = `/api/workspaces/${WS}/projects/${P}`;

const consoleErrors = [];
const downloads = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
});
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 200)}`));
page.on("download", (d) => downloads.push(d.suggestedFilename()));

// ---- the work item and its four attachments ----
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGO4Y2PzHx9mGBkKAKtclME4MGroAAAAAElFTkSuQmCC",
  "base64"
);
const PDF = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
);
const TEXT = `Hello from the preview ${rnd}\nsecond line`;
const files = [
  { name: `r6-image-${rnd}.png`, type: "image/png", buffer: PNG, kind: "image" },
  { name: `r6-doc-${rnd}.pdf`, type: "application/pdf", buffer: PDF, kind: "pdf" },
  { name: `r6-note-${rnd}.txt`, type: "text/plain", buffer: Buffer.from(TEXT), kind: "text" },
  {
    name: `r6-bundle-${rnd}.zip`,
    type: "application/zip",
    buffer: Buffer.from("PK\u0005\u0006" + "\0".repeat(18)),
    kind: "unavailable",
  },
];

const issue = await api(a.context, "POST", `${base}/issues/`, { name: `R6 Preview ${rnd}` });
const project = await api(a.context, "GET", `/api/workspaces/${WS}/projects/${P}/`);
for (const file of files) {
  const created = await api(
    a.context,
    "POST",
    `/api/assets/v2/workspaces/${WS}/projects/${P}/issues/${issue.id}/attachments/`,
    {
      name: file.name,
      type: file.type,
      size: file.buffer.length,
    }
  );
  const { url, fields } = created.upload_data;
  const upload = await a.context.request.post(url, {
    multipart: { ...fields, file: { name: file.name, mimeType: file.type, buffer: file.buffer } },
  });
  if (!upload.ok()) throw new Error(`upload of ${file.name} -> ${upload.status()}`);
  await api(
    a.context,
    "PATCH",
    `/api/assets/v2/workspaces/${WS}/projects/${P}/issues/${issue.id}/attachments/${created.asset_id}/`,
    {}
  );
}

// ---- helpers ----
const NOT_AVAILABLE = /Preview isn't available for this file|Pratinjau tidak tersedia untuk file ini/;
const dialog = () => page.locator('[role="dialog"]').filter({ has: page.locator("[data-attachment-preview]") });
const row = (file) =>
  page
    .locator("button, a")
    .filter({ hasText: file.name.replace(/\.[^.]+$/, "") })
    .first();
const titleOf = async () => (await dialog().getByRole("heading").first().innerText()).trim();
const isOpen = async () => (await dialog().count()) > 0;
const waitClosed = async () => {
  for (let i = 0; i < 40; i++) {
    if (!(await isOpen())) return true;
    await sleep(100);
  }
  return false;
};
/** what the open lightbox shows for `file`: true when the expected viewer is there */
const viewerOk = async (file) => {
  const d = dialog();
  await d.waitFor({ timeout: 10000 });
  const state = (name) => d.locator(`[data-attachment-preview-state="${name}"]`);
  if (file.kind === "image") {
    const img = state("image").locator("img");
    await img.waitFor({ timeout: 10000 });
    await page.waitForFunction(() => {
      const el = document.querySelector('[role="dialog"] [data-attachment-preview-state="image"] img');
      return el && el.complete && el.naturalWidth > 0;
    });
    return true;
  }
  if (file.kind === "pdf") {
    const frame = state("pdf");
    await frame.waitFor({ timeout: 10000 });
    return ((await frame.getAttribute("src")) ?? "").startsWith("blob:");
  }
  if (file.kind === "text") {
    const pre = state("text");
    await pre.waitFor({ timeout: 10000 });
    return (
      (await pre.evaluate((el) => el.tagName)) === "PRE" &&
      (await pre.innerText()).includes(`Hello from the preview ${rnd}`)
    );
  }
  const panel = state("unavailable");
  await panel.waitFor({ timeout: 10000 });
  return NOT_AVAILABLE.test(await panel.innerText());
};

/** One pass over the four files from the page that is open now (the peek or the detail page). */
const checkPage = async (where, prefix) => {
  const before = downloads.length;
  for (const [i, file] of files.entries()) {
    await row(file).waitFor({ timeout: 15000 });
    await row(file).click();
    let ok = false;
    let detail = "";
    try {
      ok = await viewerOk(file);
    } catch (error) {
      detail = String(error).split("\n")[0].slice(0, 160);
    }
    const shownName = ok ? await titleOf() : "";
    record(
      `${prefix}${i + 1}`,
      `${where}: ${file.kind} opens in the lightbox`,
      ok && shownName === file.name,
      detail || shownName
    );
    await page.keyboard.press("Escape");
    // a PDF viewer may keep the focus: click the page behind it is not possible while the lightbox is open
    if (!(await waitClosed()))
      await dialog()
        .getByRole("button", { name: /Close preview|Tutup pratinjau/ })
        .click();
    await waitClosed();
    await sleep(300);
  }
  record(
    `${prefix}5`,
    `${where}: no download started by a click on a row`,
    downloads.length === before,
    `${downloads.length - before} downloads`
  );
};

// ---- p1-p5: the peek view (opened from the work item list) ----
await setLayout(a.context, { layout: "list" }).catch(() => {});
await page.goto(boardUrl);
await page.waitForLoadState("networkidle").catch(() => {});
let peekOpened = true;
try {
  // the list renders only the rows in view: scroll to the new work item
  const title = page.getByText(issue.name, { exact: true });
  await page.mouse.move(700, 500);
  for (let i = 0; i < 60 && (await title.count()) === 0; i++) {
    await page.mouse.wheel(0, 800);
    await sleep(250);
  }
  await title.first().click({ timeout: 20000 });
  await row(files[0]).waitFor({ timeout: 20000 });
} catch {
  peekOpened = false;
}
record("p0", "the work item opens in the peek view", peekOpened);
if (peekOpened) {
  await sleep(1500);
  await checkPage("peek", "p");

  // p6: Esc closes only the lightbox; the peek stays
  await row(files[0]).click();
  await dialog().waitFor({ timeout: 10000 });
  await page.keyboard.press("Escape");
  const closed = await waitClosed();
  await sleep(500);
  const peekStays = (await row(files[0]).count()) > 0;
  record(
    "p6",
    "peek: Esc closes the lightbox and leaves the peek view open",
    closed && peekStays,
    `closed ${closed}, peek ${peekStays}`
  );

  // p7: arrow keys go through all attachments and wrap
  await row(files[0]).click();
  await dialog().waitFor({ timeout: 10000 });
  const seen = [await titleOf()];
  for (let i = 0; i < files.length; i++) {
    await page.keyboard.press("ArrowRight");
    await sleep(400);
    seen.push(await titleOf());
  }
  const allNames = new Set(seen);
  const wraps = seen[0] === seen[files.length];
  await page.keyboard.press("ArrowLeft");
  await sleep(400);
  const back = (await titleOf()) === seen[files.length - 1];
  record(
    "p7",
    "peek: ArrowRight visits every attachment and wraps; ArrowLeft goes back",
    allNames.size === files.length && wraps && back,
    seen.join(" > ")
  );

  // p8: the toolbar Download is a real download; "Open in new tab" is a link to the file
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
    dialog()
      .getByRole("link", { name: /^(Download|Unduh)$/ })
      .click(),
  ]);
  const current = await titleOf();
  const newTab = await dialog()
    .getByRole("link", { name: /Open in new tab|Buka di tab baru/ })
    .getAttribute("target");
  record(
    "p8",
    "peek: toolbar Download saves the file; Open in new tab is a _blank link",
    download !== null && download.suggestedFilename().includes(current.replace(/\.[^.]+$/, "")) && newTab === "_blank",
    `${download?.suggestedFilename() ?? "no download"} / target=${newTab}`
  );
  await page.keyboard.press("Escape");
  await waitClosed();

  // p9: the "⋯" menu of a row keeps a Download entry
  await row(files[0]).locator("xpath=ancestor-or-self::button[1]").locator('[aria-haspopup="menu"]').first().click();
  const entry = await page
    .getByRole("menuitem", { name: /^(Download|Unduh)$/ })
    .first()
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false
    );
  record("p9", "peek: the ⋯ menu of an attachment has a Download entry", entry);
  await page.keyboard.press("Escape");
}

// ---- d1-d5: the full work item page ----
await page.goto(`${BASE}/${WS}/browse/${project.identifier}-${issue.sequence_id}/`);
await page.waitForLoadState("networkidle").catch(() => {});
await sleep(1500);
await checkPage("detail page", "d");

await sleep(500);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("c1", "no console errors", relevant.length === 0, relevant.slice(0, 3).join(" || "));

await api(a.context, "DELETE", `${base}/issues/${issue.id}/`).catch(() => {});
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
