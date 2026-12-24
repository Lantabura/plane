/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser script: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
// UI/UX feedback round 1 (lb.6), parts A and B: the drop overlays of the work item description and attachments, and
// several files per drop. Synthetic DataTransfer drag events, then (Chromium) drags dispatched by the browser itself
// through CDP, which catch what synthetic events cannot (section R). One user, work items created for the run. Ids
// are in lantabura/ui-ux/FEEDBACK-1.md (sections A and B). The UI language is not fixed (Indonesian by default), so
// texts are matched in both languages and overlays by `data-lantabura-drop-*` attributes.
import {
  launch,
  login,
  api,
  useProject,
  setLayout,
  openPeekFromList,
  LIST_DEFAULT,
  isIgnoredConsole,
  WS,
  P,
  BASE,
  OUT,
  BROWSER,
  sleep,
  networkQuiet,
} from "./lib.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which has no outer scope
      const encode = ({ text, utf16 }) =>
        utf16 ? Uint16Array.from("\ufeff" + text, (c) => c.charCodeAt(0)) : new TextEncoder().encode(text);
      const dataTransfer = new DataTransfer();
      for (const f of files) {
        const bytes = f.png ? pngBytes : f.text ? encode(f) : new Uint8Array(f.size);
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
  await networkQuiet(page);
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
  const [gone, after] = [await noOverlays(), await attachmentCount()];
  record(
    `${where}-A8`,
    `${where}: dropping a non-image on the description shows a toast that points to Attachments`,
    toast !== null && gone && after === before,
    `${toast === null ? "no toast" : "toast"}, attachments ${before} -> ${after}, overlays ${gone ? "gone" : JSON.stringify(await bothOverlays())}`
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
  // upstream left a nameless "100% done" row when a debounced progress update came after the upload ended
  await sleep(2000);
  record("B1c", "no upload row is left once the uploads end", !(await hasText(/\d+% done/)));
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
  // B5: text files have no signature; upstream names TXT and CSV, the fork adds LOG, XML and SQL. Real text, because
  // upstream looks at the content since v1.5.3 and refuses zero bytes with a text extension.
  const text = (name, type, content) => ({ ...file(name, type), text: content });
  const files = [
    text("notes.txt", "text/plain", "plain text\n"),
    text("data.csv", "text/csv", "id,name\n1,Plane\n"),
    text("app.log", "", "10:00 started\n"),
    text("feed.xml", "text/xml", "<feed><entry/></feed>\n"),
    text("dump.sql", "", "SELECT 1;\n"),
    { ...text("utf16.sql", "", "SELECT 1;\r\nGO\r\n"), utf16: true },
  ];
  await dragInto(EDITOR, files);
  await until(async () => (await overlay("attachments")) !== null, 3000);
  await fire(OVERLAY("attachments"), "dragover", files);
  await fire(OVERLAY("attachments"), "drop", files);
  const done = await until(async () => (await attachmentCount()) === 21, 30000);
  record(
    "B5",
    "a .txt, .csv, .log, .xml, .sql and UTF-16 .sql dropped on Attachments upload",
    done !== null,
    `${await attachmentCount()} attachments (expected 21)`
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
  // `?peekId=` does not open a peek in v1.5.1: open it from the list, as a user does
  await openPeekFromList(page, a.context, issue.name);
  await page.waitForSelector(EDITOR, { timeout: 30000 });
  await sleep(1500);
  await overlaysOf("peek");
  await page.keyboard.press("Escape");
}

// ---- R: drags dispatched by the browser itself (Chromium only, CDP `Input.dispatchDragEvent`) ----
// A synthetic `dispatchEvent` runs every listener in one task, so the page cannot re-render in between; a real
// drop runs the microtasks between listeners. Both bugs found with a real drag on Linux passed the synthetic checks
// above: the stand-in zone was gone before its drop handler ran, and the description never inserted the image.
const realDropIssues = [];
if (BROWSER === "chromium") {
  const dir = join(OUT, `r6-real-drag-${rnd}`);
  mkdirSync(dir, { recursive: true });
  const onDisk = (name, bytes) => {
    const path = join(dir, name);
    writeFileSync(path, bytes);
    return path;
  };
  const pngPath = onDisk("photo.png", Buffer.from(PNG_1X1, "base64"));
  const png2Path = onDisk("photo-2.png", Buffer.from(PNG_1X1, "base64"));
  const txtPath = onDisk("notes.txt", "notes of the real drag\n");
  const cdp = await page.context().newCDPSession(page);
  const centerOf = async (selector) => {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`no box for ${selector}`);
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + Math.min(box.height / 2, 12)) };
  };
  const drag = (type, at, files) =>
    cdp.send("Input.dispatchDragEvent", { type, ...at, data: { items: [], files, dragOperationsMask: 1 } });
  /** Enters over the editor, moves to `selector` (found once the overlays show) and drops there. */
  const realDrop = async (selector, files) => {
    const start = await centerOf(`${EDITOR} p`);
    await drag("dragEnter", start, files);
    await drag("dragOver", start, files);
    await until(async () => (await overlay("attachments")) !== null, 3000);
    const at = typeof selector === "function" ? await selector() : await centerOf(selector);
    await drag("dragOver", at, files);
    await sleep(200);
    await drag("drop", at, files);
  };
  const imagesInEditor = () => page.locator(`${EDITOR} .node-imageComponent`).count();
  // the editor marks the image's asset uploaded with a PATCH on it; leaving before that destroys the editor
  // mid-upload, which upstream reports as console errors
  const assetUploaded = () =>
    page
      .waitForResponse(
        (r) =>
          r.request().method() === "PATCH" &&
          /^\/api\/assets\/v2\/workspaces\/[^/]+\/projects\/[^/]+\/[0-9a-f-]{36}\/$/.test(new URL(r.url()).pathname),
        { timeout: 20000 }
      )
      .then((r) => r.ok())
      .catch(() => false);
  /**
   * Drops `files` (default the PNG) at `target` (a selector, or a function giving the point); true when the editor has `expected`
   * images and the upload finished.
   */
  const realImageDrop = async (target = `${EDITOR} p`, expected = 1, files = [pngPath]) => {
    const uploaded = assetUploaded();
    await realDrop(target, files);
    const inserted = await until(async () => (await imagesInEditor()) === expected, 15000);
    return inserted !== null && (await uploaded);
  };
  const LINE = "Lantabura drop line";
  /** The text of the editor's blocks in order, an image as `[image]`. */
  const blocks = () =>
    page.evaluate(
      (sel) =>
        Array.from(document.querySelector(sel)?.children ?? []).map((el) =>
          el.classList.contains("node-imageComponent") ? "[image]" : (el.textContent ?? "")
        ),
      EDITOR
    );
  /** A point inside the description's drop zone, below the text: the editor has no position there. */
  const belowText = async () => {
    const zone = await page.locator(OVERLAY("description")).first().boundingBox();
    const text = await page.locator(EDITOR).first().boundingBox();
    if (!zone || !text) throw new Error("no description zone");
    const textBottom = text.y + text.height;
    const zoneBottom = zone.y + zone.height;
    if (zoneBottom - textBottom < 16) throw new Error(`no room below the text (${textBottom} vs ${zoneBottom})`);
    return { x: Math.round(zone.x + zone.width / 2), y: Math.round((textBottom + zoneBottom) / 2) };
  };

  const fresh = async (label) => {
    const created = await api(a.context, "POST", `${base}/issues/`, {
      name: `R6 Real drag ${label} ${rnd}`,
      description_html: `<p>${LINE}</p>`,
    });
    realDropIssues.push(created);
    return created;
  };
  const countOf = async (id) => {
    const list = await api(a.context, "GET", `/api/assets/v2/workspaces/${WS}/projects/${P}/issues/${id}/attachments/`);
    return (Array.isArray(list) ? list : (list.results ?? [])).length;
  };

  const onPage = await fresh("page");
  await settle(`${BASE}/${WS}/projects/${P}/issues/${onPage.id}/`);
  const r3 = await realImageDrop(belowText, 1);
  const afterR3 = await blocks();
  record(
    "page-R3",
    "a real drop below the text, still in the description zone, puts the image at the end (one line of text, the zone is taller)",
    r3 && afterR3[0] === LINE && afterR3[1] === "[image]",
    JSON.stringify(afterR3)
  );
  const r1 = await realImageDrop(`${EDITOR} p`, 3, [pngPath, png2Path]);
  const afterR1 = await blocks();
  record(
    "page-R1",
    "a real drop of 2 images on a line of the description puts both under that line, the line kept whole, and uploads them",
    r1 && afterR1[0] === LINE && afterR1[1] === "[image]" && afterR1[2] === "[image]",
    JSON.stringify(afterR1)
  );

  // no attachment yet: the stand-in zone takes the drop
  await realDrop(OVERLAY("attachments"), [pngPath, txtPath]);
  const uploaded = await until(async () => (await countOf(onPage.id)) === 2, 30000);
  record(
    "page-R2",
    "a real drop of 2 files on the attachments stand-in zone uploads both",
    uploaded !== null,
    `${await countOf(onPage.id)} attachments (expected 2)`
  );

  const inPeek = await fresh("peek");
  await openPeekFromList(page, a.context, inPeek.name);
  await page.waitForSelector(EDITOR, { timeout: 30000 });
  await sleep(1500);
  await realDrop(OVERLAY("attachments"), [pngPath, txtPath]);
  const peekUploaded = await until(async () => (await countOf(inPeek.id)) === 2, 30000);
  record(
    "peek-R2",
    "in the peek, a real drop of 2 files on the attachments stand-in zone uploads both",
    peekUploaded !== null,
    `${await countOf(inPeek.id)} attachments (expected 2)`
  );
  record(
    "peek-R1",
    "in the peek, a real drop of an image on the description inserts and uploads it",
    await realImageDrop()
  );
  await sleep(1000);
  await page.keyboard.press("Escape");
  await cdp.detach();
}

await sleep(1000);
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors", relevant.length === 0, relevant.slice(0, 3).join(" || "));
await api(a.context, "DELETE", `${base}/issues/${issue.id}/`).catch(() => {});
for (const extra of realDropIssues) await api(a.context, "DELETE", `${base}/issues/${extra.id}/`).catch(() => {});
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await setLayout(a.context, LIST_DEFAULT).catch(() => {});
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
