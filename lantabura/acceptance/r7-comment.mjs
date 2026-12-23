/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser script: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
// UI/UX feedback round 2 (lb.7): files dropped on or pasted into a comment, the submit gate, the link to an
// attachment, the image limits of the description, and Intake. Specification: lantabura/ui-ux/FEEDBACK-2.md.
// Synthetic DataTransfer events in both browsers, then (Chromium) drags dispatched by the browser itself through CDP
// (ids `*-R*`, see r6-drop.mjs for why both). One user, work items created for the run and deleted at the end.
// Slow and failing uploads: `intercept` holds or refuses the POST that creates the asset. Texts are matched in
// English and Indonesian. ONLY=page|peek|intake runs one part.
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

const ONLY = process.env.ONLY?.split(",");
const want = (part) => !ONLY || ONLY.includes(part);
const rnd = Math.random().toString(36).slice(2, 6);
const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};

const browser = await launch();
const a = await login(browser, "a");
await useProject(a.context);
const page = a.page;
const base = `/api/workspaces/${WS}/projects/${P}`;

// ---- what the page does on its own: console errors, dialogs, new pages, downloads, comments sent ----
const consoleErrors = [];
/** Set while this script makes uploads fail: the messages upstream logs for a failed upload are expected then. */
let uploadsFail = false;
const EXPECTED_WHEN_FAILING =
  /^(useFileUpload: Error in uploading file|Error in uploading (issue attachment|page asset))/;
page.on("console", (m) => {
  if (m.type() !== "error" || (uploadsFail && EXPECTED_WHEN_FAILING.test(m.text()))) return;
  consoleErrors.push(m.text().slice(0, 200));
});
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e.stack ?? e).slice(0, 300)}`));
const alerts = [];
page.on("dialog", (d) => {
  // `beforeunload` is the browser asking about unsaved changes, not the editor's alert()
  if (d.type() === "beforeunload") {
    d.accept().catch(() => {});
    return;
  }
  alerts.push(`${d.type()}: ${d.message()}`);
  d.dismiss().catch(() => {});
});
const opened = [];
a.context.on("page", (p) => opened.push(p));
const downloads = [];
page.on("download", (d) => downloads.push(d.suggestedFilename()));
let commentPosts = 0;
page.on("request", (r) => {
  if (r.method() === "POST" && /\/issues\/[^/]+\/comments\/$/.test(new URL(r.url()).pathname)) commentPosts += 1;
});

// ---- waiting ----
/** Polls until `fn` gives something truthy and returns that; null after `ms`. */
const poll = async (fn, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  return null;
};
const hasText = (re) => page.evaluate((src) => new RegExp(src, "i").test(document.body.innerText), re.source);
const TOAST = {
  tooLarge: /1 file skipped: larger than|1 file dilewati: lebih besar dari/,
  twoOver: /2 files skipped: up to 10|2 file dilewati: maksimal 10/,
  oneOver: /1 file skipped: up to 10|1 file dilewati: maksimal 10/,
  twoFailed:
    /2 files could not be uploaded and are not in the comment|2 file tidak bisa diunggah dan tidak dimasukkan ke komentar/,
  deleted: /This file was deleted from Attachments|File ini sudah dihapus dari Lampiran/,
};

// ---- files ----
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PDF_BYTES = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
);
const TXT_BYTES = Buffer.from("notes of the comment\n");
/** A file of a synthetic drag: real bytes (the type is read from them), or `size` zeros. */
const png = (name) => ({ name: `${name}-${rnd}.png`, type: "image/png", base64: PNG_1X1 });
const pdf = (name) => ({ name: `${name}-${rnd}.pdf`, type: "application/pdf", base64: PDF_BYTES.toString("base64") });
const txt = (name) => ({ name: `${name}-${rnd}.txt`, type: "text/plain", base64: TXT_BYTES.toString("base64") });

const instance = await api(a.context, "GET", "/api/instances/");
const limit = Math.round(instance.config?.file_size_limit ?? 5 * 1024 * 1024);
const limitMb = Number((limit / 1024 / 1024).toFixed(1));

/**
 * Dispatches one drag event, or a paste, carrying `files` on the middle of the first element matching `selector`.
 * Returns false when the browser drops the files from a synthetic paste.
 */
const fire = (selector, type, files) =>
  page.evaluate(
    ({ selector, type, files }) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`no element for ${selector}`);
      const data = new DataTransfer();
      for (const f of files) {
        const bytes = f.base64 ? Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0)) : new Uint8Array(f.size);
        data.items.add(new File([bytes], f.name, { type: f.type }));
      }
      if (type === "paste") {
        const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
        if (event.clipboardData?.files.length !== files.length) return false;
        el.dispatchEvent(event);
        return true;
      }
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      el.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
          clientX: box.x + box.width / 2,
          clientY: box.y + box.height / 2,
        })
      );
      return true;
    },
    { selector, type, files }
  );
const dragInto = async (selector, files) => {
  await fire(selector, "dragenter", files);
  await fire(selector, "dragover", files);
};
const drop = async (selector, files) => {
  await dragInto(selector, files);
  await poll(() => overlay("comment"), 3000);
  await fire(selector, "drop", files);
};

// ---- the page: overlays, comment boxes, comments ----
/** The description is the first editor of the page, on the full page, in the peek and in Intake. */
const DESCRIPTION = ".ProseMirror";
const CREATE = '[data-lantabura-comment-box="create"]';
const EDIT = '[data-lantabura-comment-box="edit"]';
const INTAKE_ATTACHMENTS = "[data-lantabura-intake-attachments]";
const editorOf = (box) => `${box} .ProseMirror`;
const lineOf = (box) => `${box} .ProseMirror p`;
const OVERLAY = (target) => `[data-lantabura-drop-target="${target}"]`;
const overlay = (target, within = "") =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el
      ? {
          tone: el.getAttribute("data-lantabura-drop-overlay"),
          text: el.textContent ?? "",
          overflow: Math.max(0, el.scrollHeight - el.clientHeight),
        }
      : null;
  }, `${within} ${OVERLAY(target)}`.trim());
const allOverlays = async () => ({
  description: await overlay("description"),
  attachments: await overlay("attachments"),
  comment: await overlay("comment"),
});
const tones = (o) =>
  `description ${o.description?.tone}, attachments ${o.attachments?.tone}, comment ${o.comment?.tone}`;
const DROP_HERE = /Drop files here|Lepaskan file di sini/;
const COMMENT_CAPTION = new RegExp(
  `(Insert into the comment|Sisipkan ke komentar).*${String(limitMb).replace(".", "[.,]")}\\s*MB.*10`
);

/** The lines of the editor in `box`: the text, or `[image]`. */
const blocks = (box = CREATE) =>
  page.evaluate(
    (sel) =>
      Array.from(document.querySelector(sel)?.children ?? [])
        // widgets of ProseMirror are not content (a selected image has a `ProseMirror-` class too)
        .filter((el) => !/ProseMirror-(gapcursor|widget|separator|trailingBreak)/.test(el.className))
        .map((el) => (el.classList.contains("node-imageComponent") ? "[image]" : (el.textContent ?? "").trim())),
    editorOf(box)
  );
const imagesIn = async (box = CREATE) => (await blocks(box)).filter((b) => b === "[image]").length;
const linkLine = (file) => `📎 ${file.name}`;
const isLinked = async (file, box = CREATE) =>
  (await blocks(box)).includes(linkLine(file)) &&
  (await page
    .locator(`${editorOf(box)} a[href*="/attachments/"]`)
    .filter({ hasText: file.name })
    .count()) > 0;
const submitOf = (box) =>
  page.locator(box).getByRole("button", { name: box === EDIT ? /^(Save|Simpan)$/ : /^(Comment|Komentar)$/ });
const canSubmit = async (box = CREATE) => (await submitOf(box).count()) === 1 && (await submitOf(box).isEnabled());
/** Focus without a click: a click could land on a link or an image. The editor takes the focus a frame later. */
const focusEditor = async (box, at = "end") => {
  const sel = editorOf(box);
  await page.evaluate(({ sel, at }) => void document.querySelector(sel).editor.commands.focus(at), { sel, at });
  await poll(() => page.evaluate((sel) => document.activeElement === document.querySelector(sel), sel), 3000);
};
const isBoxEmpty = async (box = CREATE) => (await blocks(box)).every((b) => b === "");
/** Starts a check with an empty box, also after a check that failed halfway. */
const clearBox = async () => {
  if (await isBoxEmpty()) return;
  await page.evaluate((sel) => document.querySelector(sel).editor.commands.clearContent(true), editorOf(CREATE));
  await poll(() => isBoxEmpty(), 3000);
};
const type = async (text) => {
  await focusEditor(CREATE);
  await page.keyboard.type(text);
  await poll(async () => (await blocks())[0] === text, 3000);
};

const listOf = (value) => (Array.isArray(value) ? value : (value.results ?? []));
const commentsOf = async (issueId) => listOf(await api(a.context, "GET", `${base}/issues/${issueId}/comments/`));
const attachmentsUrl = (issueId) => `/api/assets/v2/workspaces/${WS}/projects/${P}/issues/${issueId}/attachments/`;
const attachmentsOf = async (issueId) => listOf(await api(a.context, "GET", attachmentsUrl(issueId)));
const countOf = async (issueId) => (await attachmentsOf(issueId)).length;
const imagesInHtml = (html) => (html.match(/<image-component[^>]*\bsrc="[0-9a-f-]{36}"/g) ?? []).length;
const linksInHtml = (html) =>
  (html.match(/<a [^>]*href="https?:\/\/[^"]*\/attachments\/[0-9a-f-]{36}\/?"/g) ?? []).length;

/** Waits until the comment may be sent, sends it, and returns it as the API has it (null when it did not arrive). */
const send = async (issueId, { withEnter = false } = {}) => {
  const known = new Set((await commentsOf(issueId)).map((c) => c.id));
  if (!(await poll(() => canSubmit(), 30000))) return null;
  if (withEnter) {
    await focusEditor(CREATE, "start");
    await page.keyboard.press("Enter");
  } else await submitOf(CREATE).click();
  const sent = await poll(async () => (await commentsOf(issueId)).find((c) => !known.has(c.id)), 15000);
  // the box is emptied after the request that ties the images to the comment
  await poll(() => isBoxEmpty(), 10000);
  return sent;
};
const cardOf = (comment) => page.locator(`[id="${comment.id}"]`).first();
const linkIn = (comment, file) =>
  page.locator(`[id="comment-${comment.id}"] a[href*="/attachments/"]`).filter({ hasText: file.name }).first();
/** Images of a sent comment that really show. */
const shownImages = (comment) =>
  page.evaluate(
    (id) =>
      Array.from(document.getElementById(`comment-${id}`)?.querySelectorAll(".node-imageComponent img") ?? []).filter(
        (img) => img.complete && img.naturalWidth > 0
      ).length,
    comment.id
  );
const openEdit = async (comment) => {
  const card = cardOf(comment);
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await card.getByRole("button", { name: /^(Options|Opsi)$/ }).click();
  await page.getByRole("menuitem", { name: /^Edit$/ }).click();
  await page.waitForSelector(editorOf(EDIT));
};
const dialog = () => page.locator('[role="dialog"]').filter({ has: page.locator("[data-attachment-preview]") });

const PROJECT_ASSETS = /^\/api\/assets\/v2\/workspaces\/[^/]+\/projects\/[^/]+\/$/;
const ATTACHMENTS = /^\/api\/assets\/v2\/workspaces\/[^/]+\/projects\/[^/]+\/issues\/[^/]+\/attachments\/$/;
/** The PATCH that marks an uploaded image (not an attachment). */
const isImageDone = (r) =>
  r.request().method() === "PATCH" &&
  r.ok() &&
  /^\/api\/assets\/v2\/workspaces\/[^/]+\/projects\/[^/]+\/[0-9a-f-]{36}\/$/.test(new URL(r.url()).pathname);
/**
 * Catches the POST that creates the asset of `file` (the first request of its upload): holds it until `release()`,
 * or answers 400 with `refuse`.
 */
const intercept = async (file, { refuse = false } = {}) => {
  const path = file.type.startsWith("image/") ? PROJECT_ASSETS : ATTACHMENTS;
  const matches = (url) => path.test(url.pathname);
  let isSeen = false;
  let release;
  const released = new Promise((resolve) => {
    release = resolve;
  });
  const handler = async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON()?.name !== file.name) return route.fallback();
    isSeen = true;
    if (refuse) {
      return route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"refused by r7-comment"}' });
    }
    await released;
    return route.continue();
  };
  await page.route(matches, handler);
  return {
    seen: () => poll(() => isSeen, 15000),
    release,
    stop: () => {
      release();
      return page.unroute(matches, handler);
    },
  };
};

/** Runs one group of checks; an exception fails it and the others go on. */
const group = async (id, fn) => {
  try {
    await fn();
  } catch (error) {
    record(id, "the checks of this group ran to the end", false, String(error).split("\n")[0].slice(0, 200));
    await page.screenshot({ path: `${OUT}/r7-${id}.png` }).catch(() => {});
  }
};
const openPage = async (url) => {
  // Firefox reports NS_ERROR_FAILURE when the app redirects during the load (work item URLs): the page loads anyway
  await page.goto(url).catch(async (error) => {
    if (!String(error).includes("NS_ERROR_FAILURE")) throw error;
    await page.waitForLoadState("load").catch(() => {});
  });
  await ready();
};
const ready = async () => {
  await networkQuiet(page);
  await page.waitForSelector(editorOf(CREATE));
  await page.locator(CREATE).scrollIntoViewIfNeeded();
  // the editors take a moment after they show (the description is loaded into its editor)
  await poll(() => page.evaluate((sel) => !!document.querySelector(sel)?.editor?.isEditable, editorOf(CREATE)));
  await sleep(1000);
};

// ---- groups used in several places ----
async function overlaysOf(where) {
  const heightOf = () => page.locator(CREATE).evaluate((el) => el.getBoundingClientRect().height);
  const before = await heightOf();
  const images = [png("a"), png("b")];
  await dragInto(editorOf(CREATE), images);
  await poll(async () => Object.values(await allOverlays()).every(Boolean), 3000);
  const o = await allOverlays();
  const grown = (await heightOf()) - before;
  record(
    `${where}-O1`,
    `${where}: a dragged file shows the overlays of description, attachments and comment together`,
    o.description && o.attachments && COMMENT_CAPTION.test(o.comment?.text ?? ""),
    `${tones(o)}, comment: ${JSON.stringify(o.comment?.text)}`
  );
  record(
    `${where}-O2`,
    `${where}: the comment overlay is emphasised under the pointer, the others are not`,
    o.comment?.tone === "hover" &&
      DROP_HERE.test(o.comment.text) &&
      o.description?.tone === "idle" &&
      o.attachments?.tone === "idle",
    tones(o)
  );
  record(
    `${where}-O3`,
    `${where}: the comment box keeps its height while a file is dragged (at most 8 px more)`,
    grown <= 8,
    `${before.toFixed(0)} px, ${grown >= 0 ? "+" : ""}${grown.toFixed(1)} px; caption cut off by ${o.comment?.overflow} px`
  );
  await page.screenshot({ path: `${OUT}/r7-${where}-overlays.png` });

  await page.keyboard.press("Escape");
  const gone = await poll(async () => Object.values(await allOverlays()).every((x) => x === null), 2000);
  record(
    `${where}-O4`,
    `${where}: Esc removes all overlays`,
    gone && (await page.locator(CREATE).count()) === 1,
    tones(await allOverlays())
  );

  await dragInto(editorOf(CREATE), [pdf("doc")]);
  await poll(() => overlay("comment"), 3000);
  const p = await allOverlays();
  record(
    `${where}-O5`,
    `${where}: a PDF over the comment is welcome (no warning), while the description warns`,
    p.comment?.tone === "hover" && p.description?.tone === "warning",
    tones(p)
  );
  await page.keyboard.press("Escape");
  await poll(async () => (await overlay("comment")) === null, 2000);
}

/** A plain click on the link in a sent comment: the lightbox, no new page, no download. */
async function linkOpensLightbox(id, where, comment, file) {
  const [pages, saved] = [opened.length, downloads.length];
  await linkIn(comment, file).click();
  const shown = await dialog()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false
    );
  const title = shown ? (await dialog().getByRole("heading").first().innerText()).trim() : "";
  // a new page or a download would come after the lightbox
  await sleep(700);
  record(
    id,
    `${where}: a click on the link in a sent comment opens the lightbox, no new page and no download`,
    shown && title === file.name && opened.length === pages && downloads.length === saved,
    `lightbox ${title || "missing"}, ${opened.length - pages} new pages, ${downloads.length - saved} downloads`
  );
  await page.keyboard.press("Escape");
  return !!(await poll(async () => (await dialog().count()) === 0, 4000));
}

// ---- CDP drags (Chromium) ----
let realDrop = null;
if (BROWSER === "chromium") {
  const dir = join(OUT, `r7-real-drag-${rnd}`);
  mkdirSync(dir, { recursive: true });
  const onDisk = (file) => {
    const path = join(dir, file.name);
    writeFileSync(path, Buffer.from(file.base64, "base64"));
    return path;
  };
  const cdp = await page.context().newCDPSession(page);
  const centerOf = async (selector) => {
    const target = page.locator(selector).first();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error(`no box for ${selector}`);
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  };
  realDrop = async (selector, files) => {
    const paths = files.map(onDisk);
    const drag = (type, at) =>
      cdp.send("Input.dispatchDragEvent", { type, ...at, data: { items: [], files: paths, dragOperationsMask: 1 } });
    const start = await centerOf(selector);
    await drag("dragEnter", start);
    await drag("dragOver", start);
    if (!(await poll(() => overlay("comment"), 3000))) throw new Error("no comment overlay in a real drag");
    // the overlays make room for themselves further up, so the comment box may have moved
    const at = await centerOf(selector);
    await drag("dragOver", at);
    await sleep(200);
    await drag("drop", at);
  };
}

const created = [];
const newIssue = async (label) => {
  const issue = await api(a.context, "POST", `${base}/issues/`, {
    name: `R7 Comment ${label} ${rnd}`,
    description_html: `<p>Description ${rnd}</p>`,
  });
  created.push(`${base}/issues/${issue.id}/`);
  return issue;
};

// ==== the full work item page ====
async function fullPage() {
  const issue = await newIssue("page");
  const id = issue.id;
  await openPage(`${BASE}/${WS}/projects/${P}/issues/${id}/`);
  await group("page-O", () => overlaysOf("page"));

  let withImages = null;
  let mixed = null;
  let linkOnly = null;
  const mixedFile = txt("mixed");
  const linkFile = pdf("report");

  await group("C1", async () => {
    await clearBox();
    const LINE = "Two images below this line";
    await type(LINE);
    await drop(lineOf(CREATE), [png("one"), png("two")]);
    await poll(async () => (await imagesIn()) === 2);
    const lines = await blocks();
    record(
      "C1",
      "two images dropped on a line of text go below it, each on its own line, the text stays whole",
      lines[0] === LINE && lines[1] === "[image]" && lines[2] === "[image]" && lines.slice(3).every((l) => l === ""),
      JSON.stringify(lines)
    );
    withImages = await send(id);
    const count = await countOf(id);
    record(
      "C1b",
      "the comment is sent with both images, and they are not in Attachments",
      withImages && imagesInHtml(withImages.comment_html) === 2 && count === 0,
      `${withImages ? imagesInHtml(withImages.comment_html) : "no comment, no"} images, ${count} attachments`
    );
  });

  await group("C2", async () => {
    await clearBox();
    await drop(editorOf(CREATE), [png("first"), mixedFile]);
    await poll(() => isLinked(mixedFile), 20000);
    const lines = await blocks();
    const linkAt = lines.indexOf(linkLine(mixedFile));
    record(
      "C2",
      "an image and a TXT dropped on an empty comment: no blank line above, the image, then the link",
      lines[0] === "[image]" && linkAt === 1,
      JSON.stringify(lines)
    );
    mixed = await send(id);
    const names = (await attachmentsOf(id)).map((f) => f.attributes?.name);
    record(
      "C2b",
      "only the TXT is in Attachments; the comment is sent with the image and the link",
      mixed &&
        imagesInHtml(mixed.comment_html) === 1 &&
        linksInHtml(mixed.comment_html) >= 1 &&
        names.length === 1 &&
        names[0] === mixedFile.name,
      `attachments ${JSON.stringify(names)}`
    );
  });

  await group("C3", async () => {
    await clearBox();
    const before = await countOf(id);
    await drop(editorOf(CREATE), [linkFile]);
    const linked = await poll(() => isLinked(linkFile), 20000);
    const lines = await blocks();
    const after = await countOf(id);
    linkOnly = await send(id);
    record(
      "C3",
      "a PDF dropped on a comment: one attachment more, a link with 📎 and the name, sent holding only the link",
      linked && after === before + 1 && linkOnly && linksInHtml(linkOnly.comment_html) >= 1,
      `${JSON.stringify(lines)}, attachments ${before} -> ${after}, ${linkOnly ? "sent" : "not sent"}`
    );
  });

  await group("M1", async () => {
    await clearBox();
    const before = await countOf(id);
    const alertsBefore = alerts.length;
    const files = [
      { name: `huge-${rnd}.png`, type: "image/png", size: limit + 1 },
      ...Array.from({ length: 6 }, (_, i) => png(`m${i + 1}`)),
      ...Array.from({ length: 6 }, (_, i) => txt(`m${i + 1}`)),
    ];
    await drop(editorOf(CREATE), files);
    // the toasts come with the drop and go before the uploads end
    const toasts = await poll(async () => (await hasText(TOAST.tooLarge)) && (await hasText(TOAST.twoOver)), 4000);
    await poll(async () => (await countOf(id)) === before + 4 && (await canSubmit()), 45000);
    const lines = await blocks();
    const links = lines.filter((l) => l.startsWith("📎")).length;
    const images = lines.filter((l) => l === "[image]").length;
    const after = await countOf(id);
    record(
      "M1",
      "1 oversize image, 6 images and 6 TXT in one drop: the first 10 valid ones, 6 images and 4 links",
      images === 6 && links === 4 && after === before + 4,
      `${images} images, ${links} links, attachments ${before} -> ${after}`
    );
    record("M2", "one toast for the oversize file, one for the 2 files over the limit", toasts);
    record("M3", "no browser alert for the oversize image", alerts.length === alertsBefore, alerts.join(" | "));
    record("M4", "the comment with 10 files is sent", await send(id));
  });

  // ---- the submit gate ----
  /** The comment cannot be sent now: the button is disabled and Enter sends nothing and loses nothing. */
  const isHeld = async () => {
    const disabled = !(await canSubmit());
    const [posts, before] = [commentPosts, await blocks()];
    await focusEditor(CREATE, "start");
    await page.keyboard.press("Enter");
    await sleep(600);
    const kept =
      (await imagesIn()) === before.filter((b) => b === "[image]").length && (await blocks())[0] === before[0];
    return {
      ok: disabled && commentPosts === posts && kept,
      detail: `button ${disabled ? "disabled" : "ENABLED"}, ${commentPosts - posts} comments sent by Enter, content ${kept ? "kept" : "LOST"}`,
    };
  };

  await group("G1", async () => {
    await clearBox();
    const slow = png("slow");
    const gate = await intercept(slow);
    try {
      await type("A slow image");
      const fastDone = page.waitForResponse(isImageDone, { timeout: 20000 }).then(
        () => true,
        () => false
      );
      await drop(lineOf(CREATE), [png("fast"), slow]);
      const ran = (await gate.seen()) && (await fastDone);
      // the end of the first upload is what cleared upstream's single flag
      await sleep(300);
      const held = await isHeld();
      record(
        "G1",
        "one of two images still uploads: the button is disabled and Enter does not send",
        ran && held.ok,
        `${ran ? "" : "the uploads did not run as planned, "}${held.detail}`
      );
      gate.release();
      const enabled = await poll(() => canSubmit(), 15000);
      record("G1b", "the button is enabled once the image is uploaded, without typing", enabled);
      const sent = await send(id, { withEnter: true });
      record(
        "G1c",
        "Enter then sends the comment with both images",
        sent && imagesInHtml(sent.comment_html) === 2,
        sent ? `${imagesInHtml(sent.comment_html)} images` : "not sent"
      );
    } finally {
      await gate.stop();
    }
  });

  await group("G2", async () => {
    await clearBox();
    const slow = txt("slow");
    const gate = await intercept(slow);
    try {
      await type("A slow file");
      await drop(lineOf(CREATE), [slow]);
      const ran = await gate.seen();
      const row = page.locator(`${CREATE} [data-lantabura-comment-uploading]`);
      const rowText = (await row.count()) ? await row.first().innerText() : "";
      const held = await isHeld();
      record(
        "G2",
        'a file still uploads: "Uploading name…" shows, the button is disabled and Enter does not send',
        ran &&
          /Uploading|Mengunggah/.test(rowText) &&
          rowText.includes(slow.name) &&
          !(await isLinked(slow)) &&
          held.ok,
        `row ${JSON.stringify(rowText)}, ${held.detail}`
      );
      gate.release();
      const enabled = await poll(async () => (await canSubmit()) && (await isLinked(slow)), 15000);
      record(
        "G2b",
        "the link appears, the row goes and the button is enabled, without typing",
        enabled && (await row.count()) === 0,
        JSON.stringify(await blocks())
      );
      const sent = await send(id);
      record("G2c", "the comment is sent with the link", sent && linksInHtml(sent.comment_html) >= 1);
    } finally {
      await gate.stop();
    }
  });

  await group("F1", async () => {
    await clearBox();
    const [okImage, badImage, badFile, okFile] = [png("ok"), png("bad"), txt("bad"), txt("ok")];
    const refused = [await intercept(badImage, { refuse: true }), await intercept(badFile, { refuse: true })];
    uploadsFail = true;
    try {
      const before = await countOf(id);
      await type("Some of these fail");
      await drop(lineOf(CREATE), [okImage, badImage, badFile, okFile]);
      const toast = await poll(() => hasText(TOAST.twoFailed), 20000);
      const settled = await poll(async () => (await canSubmit()) && (await isLinked(okFile)), 15000);
      const lines = await blocks();
      record(
        "F1",
        "an image and a file refused by the API are taken out, the rest is kept, one toast counts both",
        toast &&
          settled &&
          lines[0] === "Some of these fail" &&
          lines.filter((l) => l === "[image]").length === 1 &&
          !lines.includes(linkLine(badFile)) &&
          (await countOf(id)) === before + 1,
        `toast ${toast ? "shown" : "missing"}, ${JSON.stringify(lines)}`
      );
      const sent = await send(id);
      record("F2", "the comment can be sent afterwards", sent && imagesInHtml(sent.comment_html) === 1);
    } finally {
      for (const route of refused) await route.stop();
      uploadsFail = false;
    }
  });

  await group("V1", async () => {
    await clearBox();
    const file = txt("pasted");
    const before = await countOf(id);
    await type("Pasted below");
    if (!(await fire(editorOf(CREATE), "paste", [file]))) {
      console.log(`SKIP  V1  ${BROWSER} takes the files out of a synthetic paste: check a pasted file by hand`);
      return;
    }
    const linked = await poll(() => isLinked(file), 20000);
    const [lines, after] = [await blocks(), await countOf(id)];
    const sent = await send(id);
    record(
      "V1",
      "a TXT pasted into the comment becomes an attachment and a link",
      linked && after === before + 1 && lines[0] === "Pasted below" && sent,
      `${JSON.stringify(lines)}, attachments ${before} -> ${after}`
    );
  });

  if (realDrop) {
    await group("page-R", async () => {
      await clearBox();
      const LINE = "A real drop below";
      await type(LINE);
      await realDrop(lineOf(CREATE), [png("real1"), png("real2")]);
      await poll(async () => (await imagesIn()) === 2);
      const lines = await blocks();
      const sent = await send(id);
      record(
        "page-R1",
        "a real drop of 2 images on a line: both below it, the line whole, sent",
        lines[0] === LINE &&
          lines[1] === "[image]" &&
          lines[2] === "[image]" &&
          sent &&
          imagesInHtml(sent.comment_html) === 2,
        JSON.stringify(lines)
      );

      await clearBox();
      const file = pdf("real");
      const before = await countOf(id);
      await realDrop(editorOf(CREATE), [png("real3"), file]);
      const linked = await poll(() => isLinked(file), 20000);
      const [mixedLines, after] = [await blocks(), await countOf(id)];
      const mixedSent = await send(id);
      record(
        "page-R2",
        "a real drop of an image and a PDF on an empty comment: no blank line above, one attachment more, sent",
        linked && mixedLines[0] === "[image]" && after === before + 1 && mixedSent,
        `${JSON.stringify(mixedLines)}, attachments ${before} -> ${after}`
      );
    });
  }

  await group("E1", async () => {
    if (!withImages) throw new Error("needs the comment of C1");
    await openEdit(withImages);
    await dragInto(editorOf(EDIT), [png("edit")]);
    await poll(() => overlay("comment", EDIT), 3000);
    const o = await overlay("comment", EDIT);
    record(
      "E1",
      "the edit form of a comment has the overlay, emphasised under the pointer",
      o?.tone === "hover",
      JSON.stringify(o)
    );
    await fire(lineOf(EDIT), "drop", [png("edit")]);
    await poll(async () => (await imagesIn(EDIT)) === 3);
    const lines = await blocks(EDIT);
    await poll(() => canSubmit(EDIT), 20000);
    await submitOf(EDIT).click();
    const saved = await poll(async () => {
      const comment = (await commentsOf(id)).find((c) => c.id === withImages.id);
      return comment && imagesInHtml(comment.comment_html) === 3;
    }, 15000);
    const closed = await poll(async () => (await page.locator(EDIT).count()) === 0, 5000);
    record("E2", "an image dropped there is saved with the comment", saved && closed, JSON.stringify(lines));
  });

  // ---- after one reload: what was sent is still there ----
  await group("P1", async () => {
    // the attachment of the C2 comment is deleted while nobody looks (X1)
    const gone = (await attachmentsOf(id)).find((f) => f.attributes?.name === mixedFile.name);
    if (gone) await api(a.context, "DELETE", `${attachmentsUrl(id)}${gone.id}/`);
    await networkQuiet(page);
    await openPage(`${BASE}/${WS}/projects/${P}/issues/${id}/`);
    if (!withImages || !mixed) throw new Error("needs the comments of C1 and C2");
    await cardOf(withImages).scrollIntoViewIfNeeded();
    const saved = (await commentsOf(id)).find((c) => c.id === withImages.id);
    const expected = imagesInHtml(saved?.comment_html ?? "");
    await poll(async () => (await shownImages(withImages)) >= 3, 15000);
    const shown = await shownImages(withImages);
    record(
      "P1",
      "after a reload the 2 images of the new comment and the one added by the edit show",
      shown === 3,
      `${shown} of ${expected} saved images show`
    );
    record(
      "P2",
      "after a reload the image of the mixed comment shows",
      await poll(async () => (await shownImages(mixed)) === 1, 10000)
    );

    await linkIn(mixed, mixedFile).click();
    const toast = await poll(() => hasText(TOAST.deleted), 8000);
    record(
      "X1",
      "the link to a deleted attachment stays; a click says that it was deleted and opens no lightbox",
      gone && toast && (await dialog().count()) === 0,
      `${gone ? "" : "the attachment was not there to delete, "}toast ${toast ? "shown" : "missing"}`
    );
  });

  await group("L1", async () => {
    if (!linkOnly) throw new Error("needs the comment of C3");
    await linkOpensLightbox("L1", "page", linkOnly, linkFile);
    const [pages, saved] = [opened.length, downloads.length];
    await linkIn(linkOnly, linkFile).click({ modifiers: ["Control"] });
    await sleep(1000);
    record(
      "L2",
      "a ctrl-click on the link does not open the lightbox",
      (await dialog().count()) === 0,
      `left to the browser: ${opened.length - pages} new pages, ${downloads.length - saved} downloads`
    );
    for (const extra of opened.slice(pages)) await extra.close().catch(() => {});
    await page.bringToFront();
  });

  await group("E3", async () => {
    if (!linkOnly) throw new Error("needs the comment of C3");
    const before = await countOf(id);
    await openEdit(linkOnly);
    await focusEditor(EDIT);
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("The link is gone");
    await poll(() => canSubmit(EDIT), 5000);
    await submitOf(EDIT).click();
    const saved = await poll(async () => {
      const comment = (await commentsOf(id)).find((c) => c.id === linkOnly.id);
      return comment?.comment_html.includes("The link is gone") && linksInHtml(comment.comment_html) === 0;
    }, 10000);
    await sleep(500);
    const after = await countOf(id);
    record(
      "E3",
      "removing the link in the edit form keeps the attachment",
      saved && after === before,
      `link ${saved ? "removed" : "NOT removed"}, attachments ${before} -> ${after}`
    );
  });

  await group("D1", async () => {
    let done = 0;
    const count = (r) => {
      if (isImageDone(r)) done += 1;
    };
    page.on("response", count);
    const images = Array.from({ length: 11 }, (_, i) => png(`d${i + 1}`));
    await drop(DESCRIPTION, images);
    const toast = await poll(() => hasText(TOAST.oneOver), 4000);
    const inserted = () => page.locator(DESCRIPTION).first().locator(".node-imageComponent").count();
    await poll(async () => (await inserted()) >= 10 && done >= 10, 30000);
    page.off("response", count);
    record(
      "D1",
      "11 images dropped on the description: 10 are inserted and one toast says 1 was skipped",
      toast && (await inserted()) === 10 && done === 10,
      `${await inserted()} images, ${done} uploads, toast ${toast ? "shown" : "missing"}`
    );
    // leave only when the description is saved: a page that closes in between logs errors
    await poll(async () => {
      const saved = await api(a.context, "GET", `${base}/issues/${id}/`);
      return imagesInHtml(saved.description_html ?? "") === 10;
    }, 10000);
    await networkQuiet(page);
  });
}

// ==== the peek ====
async function peek() {
  const issue = await newIssue("peek");
  await openPeekFromList(page, a.context, issue.name);
  await ready();
  await group("peek-O", () => overlaysOf("peek"));

  await group("peek-C", async () => {
    await clearBox();
    const LINE = "In the peek";
    const file = pdf("peek");
    await type(LINE);
    const files = [png("peek1"), png("peek2"), file];
    // the real thing where the browser allows it, the page above has the synthetic one
    await (realDrop ?? drop)(lineOf(CREATE), files);
    const linked = await poll(() => isLinked(file), 20000);
    const lines = await blocks();
    const sent = await send(issue.id);
    const count = await countOf(issue.id);
    record(
      realDrop ? "peek-R1" : "peek-C1",
      `peek: ${realDrop ? "a real drop of" : ""} 2 images and a PDF below a line: images, link, one attachment, sent`,
      linked &&
        lines[0] === LINE &&
        lines[1] === "[image]" &&
        lines[2] === "[image]" &&
        lines[3] === linkLine(file) &&
        sent &&
        count === 1,
      `${JSON.stringify(lines)}, ${count} attachments, ${sent ? "sent" : "not sent"}`
    );
    if (!sent) return;
    record(
      "peek-P1",
      "peek: the images of the sent comment show",
      await poll(async () => (await shownImages(sent)) === 2, 10000)
    );
    const closed = await linkOpensLightbox("peek-L1", "peek", sent, file);
    await sleep(300);
    const stays = (await page.locator(CREATE).count()) === 1;
    record(
      "peek-L2",
      "peek: Esc closes the lightbox and leaves the peek open",
      closed && stays,
      `closed ${closed}, peek ${stays}`
    );
  });
  await networkQuiet(page);
}

// ==== Intake ====
async function intake() {
  await api(a.context, "PATCH", `${base}/`, { inbox_view: true });
  const name = `R7 Intake ${rnd}`;
  await api(a.context, "POST", `${base}/intake-issues/`, {
    issue: { name, priority: "none", description_html: `<p>Intake ${rnd}</p>` },
  });
  const row = listOf(await api(a.context, "GET", `${base}/intake-issues/`)).find(
    (r) => (r.issue?.name ?? r.name) === name
  );
  const id = row?.issue?.id ?? row?.issue_detail?.id;
  if (!id) throw new Error("the created intake work item is not in the API's list");
  created.push(`${base}/intake-issues/${id}/`);
  await openPage(`${BASE}/${WS}/projects/${P}/intake/?currentTab=open&inboxIssueId=${id}`);
  await group("intake-O", () => overlaysOf("intake"));

  await group("intake-A", async () => {
    const input = page.locator(`${INTAKE_ATTACHMENTS} input[type="file"]`);
    const multiple = (await input.count()) > 0 && (await input.first().evaluate((el) => el.multiple));
    record("intake-A1", "Intake: the picker of Attachments takes several files", multiple);

    const files = [png("intake"), txt("intake")];
    await dragInto(INTAKE_ATTACHMENTS, files);
    const target = `${INTAKE_ATTACHMENTS} ${OVERLAY("attachments")}`;
    await page.waitForSelector(target, { state: "attached", timeout: 5000 });
    await dragInto(target, files);
    await fire(target, "drop", files);
    await poll(async () => (await countOf(id)) === 2, 20000);
    await sleep(500);
    const count = await countOf(id);
    record("intake-A2", "Intake: two files dropped on Attachments upload both", count === 2, `${count} attachments`);
  });

  await group("intake-C", async () => {
    await clearBox();
    const before = await countOf(id);
    const file = txt("intake-comment");
    await drop(editorOf(CREATE), [png("intake-comment"), file]);
    const linked = await poll(() => isLinked(file), 20000);
    const lines = await blocks();
    const sent = await send(id);
    const after = await countOf(id);
    record(
      "intake-C1",
      "Intake: an image and a TXT dropped on the comment: the image, the link, one attachment more, sent",
      linked && lines[0] === "[image]" && sent && imagesInHtml(sent.comment_html) === 1 && after === before + 1,
      `${JSON.stringify(lines)}, attachments ${before} -> ${after}, ${sent ? "sent" : "not sent"}`
    );
  });
  await networkQuiet(page);
}

const project = await api(a.context, "GET", `${base}/`);
if (want("page")) await group("page", fullPage);
if (want("peek")) await group("peek", peek);
if (want("intake")) await group("intake", intake);

record("8-alert", "no browser alert in the whole run", alerts.length === 0, alerts.slice(0, 3).join(" || "));
const relevant = consoleErrors.filter((e) => !isIgnoredConsole(e));
record("9-console", "no console errors", relevant.length === 0, relevant.slice(0, 3).join(" || "));

for (const path of created) await api(a.context, "DELETE", path).catch(() => {});
if (!project.inbox_view) await api(a.context, "PATCH", `${base}/`, { inbox_view: false }).catch(() => {});
await setLayout(a.context, LIST_DEFAULT).catch(() => {});
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass }))));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
