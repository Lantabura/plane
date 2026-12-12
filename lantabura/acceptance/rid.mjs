/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow -- sequential browser scripts: awaits in loops are the point, and page.evaluate callbacks repeat names on purpose */
// R-ID acceptance (SPEC section 6): Indonesian is the default language and the glossary is applied.
// Spot checks of the running UI; the key parity of the locale files is lantabura/checks/locales.ts.
import { launch, login, api, useProject, BASE, WS, sleep } from "./lib.mjs";

const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};
const text = (page) => page.evaluate(() => document.body.innerText);
const missing = (body, words) => words.filter((w) => !body.includes(w));

const browser = await launch();

// 1. signed out, nothing stored: the login page starts in Indonesian ("Continue" -> "Lanjutkan")
{
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(30000);
  await page.goto(BASE + "/");
  await page
    .getByText("Lanjutkan", { exact: true })
    .first()
    .waitFor()
    .catch(() => {});
  const body = await text(page);
  record(
    "rid-signed-out",
    "signed-out login page starts in Indonesian",
    body.includes("Lanjutkan"),
    body.includes("Lanjutkan") ? "" : body.slice(0, 120).replace(/\n+/g, " | ")
  );
}

// 2. a profile with the backend default `en` is shown in Indonesian
const b = await login(browser, "b");
await useProject(b.context);
const profile = await api(b.context, "GET", "/api/users/me/profile/");
await sleep(1500);
{
  const body = await text(b.page);
  const gone = missing(body, ["Beranda", "Pekerjaan kamu"]);
  record(
    "rid-default",
    "profile language is the backend default (en) and the UI is Indonesian",
    profile.language === "en" && gone.length === 0,
    `profile.language=${profile.language}${gone.length ? `, missing ${gone.join(", ")}` : ""}`
  );
}

// 3. glossary on a work item: Aktivitas, Komentar, "kamu" register, work item terms stay English
{
  await b.page.goto(`${BASE}/${WS}/browse/RT-1/`);
  await b.page
    .getByText("Aktivitas", { exact: true })
    .first()
    .waitFor()
    .catch(() => {});
  await sleep(1500);
  const body = await text(b.page);
  const gone = missing(body, ["Aktivitas", "Komentar", "Tambah sub-work item", "(Kamu)"]);
  record(
    "rid-glossary",
    "work item page uses the glossary (Aktivitas, Komentar, sub-work item, kamu)",
    gone.length === 0,
    gone.length ? `missing ${gone.join(", ")}` : ""
  );
}

// 4. settings > preferences: the language dropdown reads the shown language
{
  await b.page.goto(`${BASE}/settings/profile/preferences`);
  await b.page
    .getByText("Preferensi", { exact: true })
    .first()
    .waitFor()
    .catch(() => {});
  await sleep(1500);
  const body = await text(b.page);
  const gone = missing(body, ["Bahasa & Waktu", "Indonesian", "kamu"]);
  record(
    "rid-settings",
    "language dropdown reads Indonesian, page text in Indonesian",
    gone.length === 0,
    gone.length ? `missing ${gone.join(", ")}` : ""
  );
}

await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
