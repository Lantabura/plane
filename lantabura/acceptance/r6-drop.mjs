/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser script: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
// UI/UX feedback round 1 (lb.6), parts A and B: the drop overlays of the work item description and attachments, and
// several files per drop. Synthetic DataTransfer drag events (no real OS drag), one user, one work item created for
// the run. Ids are in lantabura/ui-ux/FEEDBACK-1.md (sections A and B). The UI language is not fixed (Indonesian by
// default), so texts are matched in both languages and overlays by `data-lantabura-drop-*` attributes.
import { launch, login, api, useProject, isIgnoredConsole, WS, P, BASE, OUT, sleep } from "./lib.mjs";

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
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
});
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 200)}`));

const MB = 1024 * 1024;
const instance = await api(a.context, "GET", "/api/instances/");
const limit = Math.round(instance.config?.file_size_limit ?? 5 * MB);
const limitMb = Number((limit / MB).toFixed(1));

const issue = await api(a.context, "POST", `${base}/issues/`, { name: `R6 Drop ${rnd}` });
const attachmentsUrl = `/api/assets/v2/workspaces/${WS}/projects/${P}/issues/${issue.id}/attachments/`;
const attachmentCount = async () => {
  const list = await api(a.context, "GET", attachmentsUrl);
  return (Array.isArray(list) ? list : (list.results ?? [])).length;
};

/** polls until pred() is truthy; returns seconds or null */
const until = async (pred, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await pred()) return (Date.now() - t0) / 1000;
    await sleep(100);
  }
  return null;
};

const OVERLAY = (target) => `[data-lantabura-drop-target="${target}"]`;
const overlay = (target) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? { tone: el.getAttribute("data-lantabura-drop-overlay"), text: el.textContent ?? "" } : null;
  }, OVERLAY(target));
const bothOverlays = async () => [await overlay("description"), await overlay("attachments")];
const noOverlays = async () => (await bothOverlays()).every((o) => o === null);

/**
 * Files of the synthetic drag: `{ name, type, size, png }`. Upstream detects the type of an upload from the file's
 * first bytes only (`packages/services/src/file/helper.ts`), so a file that must upload carries a real 1x1 PNG;
 * the others are zeros.
 */
const file = (name, type = "text/plain", size = 16) => ({ name, type, size, png: false });
const png = (name) => ({ name, type: "image/png", size: 0, png: true });
const many = (count, prefix = "f") => Array.from({ length: count }, (_, i) => png(`${prefix}${i + 1}.png`));
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Dispatches one drag event of type `type` on the first element matching `selector`, carrying `files`. */
const fire = (selector, type, files = []) =>
  page.evaluate(
    ({ selector, type, files, pngBase64 }) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`no element for ${selector}`);
      const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      for (const f of files) {
        const bytes = f.png ? pngBytes : new Uint8Array(f.size);
        dataTransfer.items.add(new File([bytes], f.name, { type: f.type }));
      }
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    },
    { selector, type, files, pngBase64: PNG_1X1 }
  );
const EDITOR = ".ProseMirror";
/** A file enters over the editor, as the OS drag does: dragenter, then dragover. */
const dragInto = async (selector, files) => {
  await fire(selector, "dragenter", files);
  await fire(selector, "dragover", files);
};
const hasText = (re) => page.evaluate((src) => new RegExp(src, "i").test(document.body.innerText), re.source);
const settle = async (url) => {
  // Firefox reports NS_ERROR_FAILURE when the app redirects during the load (work item URLs): the page loads anyway
  await page.goto(url).catch(async (error) => {
    if (!String(error).includes("NS_ERROR_FAILURE")) throw error;
    await page.waitForLoadState("load").catch(() => {});
  });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForSelector(EDITOR, { timeout: 30000 });
  await sleep(1500);
};

const IMAGES = [file("a.png", "image/png"), file("b.jpg", "image/jpeg")];
const PDF = [file("doc.pdf", "application/pdf")];

// A caption mentions the formats / the limits, in any language
const DESCRIPTION_CAPTION = /JPG, PNG, WebP, GIF/;
const ATTACHMENTS_CAPTION = new RegExp(`${limitMb}\\s*MB.*10|10.*${limitMb}\\s*MB`);
const DROP_HERE = /Drop files here|Lepaskan file di sini/;

async function overlaysOf(where) {
  // ---- A: overlays ----
  await dragInto(EDITOR, IMAGES);
  const shown = await until(async () => (await bothOverlays()).every(Boolean), 3000);
  const [d, t] = await bothOverlays();
  record(
    `${where}-A1`,
    `${where}: a file dragged in shows the overlay of both targets, with what they accept`,
    shown !== null && DESCRIPTION_CAPTION.test(d?.text ?? "") && ATTACHMENTS_CAPTION.test(t?.text ?? ""),
    `description: ${JSON.stringify(d)} attachments: ${JSON.stringify(t)}`
  );
  record(
    `${where}-A2`,
    `${where}: the target under the pointer is emphasised and says "Drop files here"`,
    d?.tone === "hover" && DROP_HERE.test(d.text) && t?.tone === "idle" && !DROP_HERE.test(t.text),
    `description ${d?.tone}, attachments ${t?.tone}`
  );

  await dragInto(OVERLAY("attachments"), IMAGES);
  const [d2, t2] = await bothOverlays();
  record(
    `${where}-A3`,
    `${where}: the emphasis follows the pointer to the attachments`,
    d2?.tone === "idle" && t2?.tone === "hover" && DROP_HERE.test(t2.text),
    `description ${d2?.tone}, attachments ${t2?.tone}`
  );
  await page.screenshot({ path: `${OUT}/r6-${where}-overlays.png` });

  await page.keyboard.press("Escape");
  record(`${where}-A4`, `${where}: Esc removes both overlays`, (await until(noOverlays, 2000)) !== null);

  await dragInto(EDITOR, IMAGES);
  await fire(EDITOR, "dragleave", IMAGES);
  record(`${where}-A5`, `${where}: leaving the panel removes both overlays`, (await until(noOverlays, 2000)) !== null);

  // a drag of text or a link is not a file drag
  await page.evaluate((sel) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", "just text");
    document.querySelector(sel).dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer }));
  }, EDITOR);
  await sleep(300);
  record(`${where}-A6`, `${where}: a text drag shows nothing`, await noOverlays());

  await dragInto(EDITOR, PDF);
  await until(async () => (await overlay("description")) !== null, 3000);
  const warn = await overlay("description");
  record(
    `${where}-A7`,
    `${where}: a non-image over the description turns its overlay into a warning`,
    warn?.tone === "warning" && /images only|hanya menerima gambar/i.test(warn.text),
    JSON.stringify(warn)
  );
  await page.screenshot({ path: `${OUT}/r6-${where}-warning.png` });

  const before = await attachmentCount();
  await fire(EDITOR, "drop", PDF);
  const toast = await until(() => hasText(/not an image|bukan gambar/), 4000);
  record(
    `${where}-A8`,
    `${where}: dropping a non-image on the description shows a toast that points to Attachments`,
    toast !== null && (await noOverlays()) && (await attachmentCount()) === before,
    toast === null ? "no toast" : "attachment count unchanged, overlays gone"
  );
}

// ---- the full work item page ----
await settle(`${BASE}/${WS}/projects/${P}/issues/${issue.id}/`);
await overlaysOf("page");

// ---- B: several files per drop (no attachment yet: the stand-in zone takes the drop) ----
{
  await dragInto(EDITOR, many(3));
  await until(async () => (await overlay("attachments")) !== null, 3000);
  await fire(OVERLAY("attachments"), "dragover", many(3));
  await fire(OVERLAY("attachments"), "drop", many(3));
  const done = await until(async () => (await attachmentCount()) === 3, 30000);
  record("B1", "a drop of 3 files uploads 3 attachments", done !== null, `${await attachmentCount()} attachments`);
  await until(() => hasText(/3 attachments uploaded|3 lampiran berhasil diunggah/), 5000);
  // the section lists them (the work item has attachments now)
  const rows = await until(async () => (await hasText(/f1\.png/)) && (await hasText(/f3\.png/)), 8000);
  record("B1b", "the three files show in the Attachments section", rows !== null);
}

{
  const files = [png("ok1.png"), file("big.bin", "application/octet-stream", limit + 1), png("ok2.png")];
  await dragInto(EDITOR, files);
  await until(async () => (await overlay("attachments")) !== null, 3000);
  await fire(OVERLAY("attachments"), "dragover", files);
  await fire(OVERLAY("attachments"), "drop", files);
  const done = await until(async () => (await attachmentCount()) === 5, 30000);
  const toast = await until(() => hasText(/skipped: larger than|dilewati: lebih besar dari/), 4000);
  record(
    "B2",
    "a file over the size limit is skipped, the others upload, one toast says so",
    done !== null && toast !== null,
    `${await attachmentCount()} attachments (expected 5), toast ${toast === null ? "missing" : "shown"}`
  );
}

{
  const files = many(12, "m");
  await dragInto(EDITOR, files);
  await until(async () => (await overlay("attachments")) !== null, 3000);
  await fire(OVERLAY("attachments"), "dragover", files);
  await fire(OVERLAY("attachments"), "drop", files);
  const done = await until(async () => (await attachmentCount()) === 15, 90000);
  const toast = await until(() => hasText(/2 files skipped: up to 10|2 file dilewati: maksimal 10/), 4000);
  record(
    "B3",
    "12 files: the first 10 upload and a toast says the other 2 were skipped",
    done !== null && toast !== null,
    `${await attachmentCount()} attachments (expected 15), toast ${toast === null ? "missing" : "shown"}`
  );
  await sleep(1500);
  const final = await attachmentCount();
  record("B3b", "nothing uploads after the first 10 of a drop", final === 15, `${final} attachments`);
}

{
  // B5: text files have no signature; the fork names their type, so they upload (upstream refused them)
  const files = [file("notes.txt", "text/plain", 64), file("data.csv", "text/csv", 64)];
  await dragInto(EDITOR, files);
  await until(async () => (await overlay("attachments")) !== null, 3000);
  await fire(OVERLAY("attachments"), "dragover", files);
  await fire(OVERLAY("attachments"), "drop", files);
  const done = await until(async () => (await attachmentCount()) === 17, 30000);
  record(
    "B5",
    "a .txt and a .csv dropped on Attachments upload",
    done !== null,
    `${await attachmentCount()} attachments (expected 17)`
  );
}

{
  // the paperclip of the toolbar takes several files
  const multiple = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('input[type="file"]')];
    return { count: inputs.length, multiple: inputs.filter((i) => i.multiple).length };
  });
  record(
    "B4",
    "the paperclip's file picker allows several files",
    multiple.count > 0 && multiple.multiple === multiple.count,
    JSON.stringify(multiple)
  );
}

// ---- A again in the peek ----
{
  // `?peekId=` does not open a peek in v1.5.1: click the work item in the list, scrolling to it (the list renders
  // only the rows in view)
  await page.goto(`${BASE}/${WS}/projects/${P}/issues/`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(1500);
  const title = page.getByText(issue.name, { exact: true });
  await page.mouse.move(700, 500);
  for (let i = 0; i < 60 && (await title.count()) === 0; i++) {
    await page.mouse.wheel(0, 800);
    await sleep(250);
  }
  await title.first().click();
  await page.waitForSelector(EDITOR, { timeout: 30000 });
  await sleep(1500);
  await overlaysOf("peek");
  await page.keyboard.press("Escape");
}

await sleep(1000);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors", relevant.length === 0, relevant.slice(0, 3).join(" || "));
await api(a.context, "DELETE", `${base}/issues/${issue.id}/`).catch(() => {});
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
