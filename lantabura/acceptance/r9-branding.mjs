/* oxlint-disable eslint/no-await-in-loop, eslint/no-shadow, unicorn/consistent-function-scoping -- sequential browser script: awaits in loops are the point, and page.evaluate callbacks run in the page, so they repeat names and carry their own helpers */
// Plane's own commerce and promotion stay hidden for everybody, and "What's new?" shows the fork's release notes
// (lantabura/ui-ux/FEEDBACK-3.md). Most checks are about absence, so each one first waits for something that must be on
// the same page: a blank page must fail.
import { readFileSync, readdirSync } from "node:fs";
import { launch, login, api, useProject, setLayout, isIgnoredConsole } from "./lib.mjs";
import { WS, P, BASE, OUT, PASSWORD, networkQuiet, sleep } from "./lib.mjs";

const results = [];
const record = (id, name, pass, detail) => {
  results.push({ id, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}  ${detail ?? ""}`);
};
/** One check: `fn` returns [passed, detail]; an error is a FAIL with a screenshot, and the script goes on. */
const check = async (id, name, page, fn) => {
  try {
    const [pass, detail] = await fn();
    record(id, name, pass, detail);
    if (!pass) await page.screenshot({ path: `${OUT}/r9-${id}.png` }).catch(() => {});
  } catch (error) {
    record(id, name, false, String(error).split("\n")[0].slice(0, 200));
    await page.screenshot({ path: `${OUT}/r9-${id}.png` }).catch(() => {});
  }
};

// the interface is Indonesian: its strings come from the locale files, a key that is gone stops the script
const strings = new Map();
const flatten = (node, prefix) => {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") strings.set(prefix + key, value);
    else flatten(value, `${prefix}${key}.`);
  }
};
const locale = new URL("../../packages/i18n/src/locales/id/", import.meta.url);
for (const file of readdirSync(locale)) flatten(JSON.parse(readFileSync(new URL(file, locale), "utf8")), "");
const t = (key) => {
  if (!strings.has(key)) throw new Error(`no Indonesian string for ${key}`);
  return strings.get(key);
};
const T = {
  help: t("power_k.group_titles.help"),
  documentation: t("documentation"),
  shortcuts: t("keyboard_shortcuts"),
  whatsNew: t("whats_new"),
  editionBadge: t("aria_labels.projects_sidebar.edition_badge"),
  projectMenu: t("aria_labels.projects_sidebar.toggle_quick_actions_menu"),
  publish: t("publish_project"),
  copyLink: t("copy_link"),
  archives: t("archives"),
  settings: t("settings"),
  billing: t("workspace_settings.settings.billing_and_plans.title"),
  general: t("workspace_settings.settings.general.title"),
  members: t("workspace_settings.settings.members.title"),
  searchCommands: t("power_k.search_menu.search_commands"),
  noResults: t("power_k.search_menu.no_results"),
  openSettings: t("power_k.navigation_actions.open_workspace_setting"),
  openShortcuts: t("power_k.help_actions.open_keyboard_shortcuts"),
  openDocs: t("power_k.help_actions.open_plane_documentation"),
  forum: t("power_k.help_actions.join_forum"),
  reportBug: t("power_k.help_actions.report_bug"),
};

const consoleErrors = [];
const watchConsole = (page, who) => {
  page.on("console", (m) => {
    if (m.type() === "error" && !isIgnoredConsole(m.text())) consoleErrors.push(`${who}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => {
    const text = String(e?.stack ?? e);
    if (!isIgnoredConsole(text)) consoleErrors.push(`${who}: pageerror: ${text.slice(0, 300)}`);
  });
};
const poll = async (fn, ms = 10000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  return null;
};
const visible = (locator) => locator.filter({ visible: true });

/** Before the browser leaves a page: Firefox logs errors for a page that is left while it is busy (r8 does the same). */
const settle = (page) => networkQuiet(page, { quietMs: 2000 });
const go = async (page, path) => {
  await settle(page);
  await page.goto(BASE + path).catch(() => {});
};
const titles = [];
const noteTitle = async (page) => titles.push(await page.title());

const HOME = `/${WS}/`;
const projectRow = (page) => page.locator(`#main-sidebar [id="${P}"]`).first();
const helpButton = (page) => visible(page.getByRole("button", { name: T.help })).first();
/** The workspace shell is there: sidebar with the project, top bar with the "?" button, and what the page loads. */
const shellReady = async (page) => {
  await projectRow(page).waitFor();
  await helpButton(page).waitFor();
  await networkQuiet(page);
};
/** The greeting of Home, which no other page has. */
const homeReady = async (page) => {
  await page.locator("h2", { hasText: t("good") }).waitFor();
  await shellReady(page);
};
const generalReady = async (page) => {
  await page.locator('input#name[name="name"]').waitFor();
  await networkQuiet(page);
};
const menuItems = async (page) => {
  const items = visible(page.getByRole("menuitem"));
  await items.first().waitFor();
  return (await items.allInnerTexts()).map((text) => text.trim());
};
const closeMenu = async (page) => {
  await page.keyboard.press("Escape");
  await visible(page.getByRole("menuitem")).first().waitFor({ state: "hidden" });
};

const browser = await launch();
const a = await login(browser, "a"); // workspace admin
const b = await login(browser, "b"); // workspace member
await useProject(a.context);
for (const [who, { page }] of Object.entries({ a, b })) {
  page.setDefaultTimeout(15000);
  watchConsole(page, who);
}

// ---- the workspace shell, for both roles ----
// exactly the release of this checkout: package.json of the web app and the first release note
const ROOT = new URL("../../", import.meta.url);
const PLANE = /PLANE_VERSION = "([\d.]+)"/.exec(
  readFileSync(new URL("apps/web/lantabura/release-notes/plane-version.ts", ROOT), "utf8")
)[1];
const NEWEST = /version: "(lb\.[\d.]+)"/.exec(
  readFileSync(new URL("apps/web/lantabura/release-notes/notes.ts", ROOT), "utf8")
)[1];
const VERSION = `v${PLANE}-${NEWEST}`;
for (const [who, { page }] of Object.entries({ admin: a, member: b })) {
  await check(`shell-${who}-promo`, `${who}: no GitHub star and no "Community" button`, page, async () => {
    await go(page, HOME);
    await homeReady(page);
    await noteTitle(page);
    const found = {
      star: await page.locator('a[href*="github.com/makeplane"]').count(),
      starText: await page.getByText(/star us on github/i).count(),
      edition: await page.getByRole("button", { name: T.editionBadge }).count(),
      community: await page.getByText("Community", { exact: true }).count(),
    };
    return [Object.values(found).every((n) => n === 0), JSON.stringify(found)];
  });

  await check(`shell-${who}-bar`, `${who}: the sidebar has no bar at its bottom`, page, async () => {
    await shellReady(page);
    const { width, bars } = await page.locator("#main-sidebar").evaluate((sidebar) => {
      const own = sidebar.getBoundingClientRect();
      // the bar of the edition badge: 48 px high, as wide as the sidebar, with a line on top, against the bottom edge
      const bars = [...sidebar.querySelectorAll("*")].filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          Math.abs(r.bottom - own.bottom) <= 2 &&
          Math.abs(r.height - 48) <= 4 &&
          r.width >= own.width * 0.9 &&
          parseFloat(getComputedStyle(el).borderTopWidth) > 0
        );
      });
      return { width: own.width, bars: bars.map((el) => el.className) };
    });
    return [width > 200 && bars.length === 0, `sidebar ${Math.round(width)} px, ${bars.length} bar(s) ${bars.join()}`];
  });

  await check(`shell-${who}-help`, `${who}: the "?" menu has three entries and the fork's version`, page, async () => {
    await helpButton(page).click();
    const items = await menuItems(page);
    const version = visible(page.getByText(VERSION)).first();
    const text = await version.innerText({ timeout: 5000 }).catch(() => "no version");
    await closeMenu(page);
    const wanted = [T.documentation, T.shortcuts, T.whatsNew];
    return [
      items.length === wanted.length && wanted.every((name) => items.includes(name)) && text.endsWith(VERSION),
      `${items.join(" | ")}; ${text}`,
    ];
  });
}

// ---- workspace settings ----
await check("settings-nav", "the settings sidebar has no Billing, the rest is there", a.page, async () => {
  await go(a.page, `/${WS}/settings/`);
  await generalReady(a.page);
  await noteTitle(a.page);
  const link = (path) => visible(a.page.locator(`a[href="/${WS}/settings/${path}"]`));
  for (const path of ["", "members/", "exports/", "webhooks/"]) await link(path).first().waitFor();
  const links = await a.page.locator('a[href*="/settings/billing"]').count();
  const texts = await a.page.getByText(T.billing, { exact: true }).count();
  return [links === 0 && texts === 0, `${links} link(s), ${texts} text(s)`];
});

/** Runs in the page before its own code: keeps every text that ever enters the document and looks like selling. */
const watchPrices = () => {
  const KEY = "r9-prices";
  const PRICE = /\$|upgrade|penagihan/i;
  const seen = JSON.parse(sessionStorage.getItem(KEY) ?? '{"texts":0,"bad":[]}');
  const look = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.data.trim();
      if (!text || node.parentElement?.closest("script, style, noscript")) return;
      seen.texts += 1;
      if (PRICE.test(text)) seen.bad.push(text.slice(0, 80));
    } else for (const child of node.childNodes) look(child);
  };
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") look(record.target);
      else for (const node of record.addedNodes) look(node);
    }
    sessionStorage.setItem(KEY, JSON.stringify(seen));
  }).observe(document, { childList: true, subtree: true, characterData: true });
};
for (const [who, { context }] of Object.entries({ admin: a, member: b })) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  watchConsole(page, `billing ${who}`);
  await page.addInitScript(watchPrices);
  await check(
    `settings-billing-${who}`,
    `${who}: the address of Billing ends on the general settings, a price never shows`,
    page,
    async () => {
      await page.goto(`${BASE}/${WS}/settings/billing`).catch(() => {});
      await generalReady(page);
      await settle(page); // a late render counts too
      const path = new URL(page.url()).pathname;
      const seen = await page.evaluate(() => JSON.parse(sessionStorage.getItem("r9-prices") ?? "null"));
      return [
        path === `/${WS}/settings/` && seen?.texts > 0 && seen.bad.length === 0,
        `${path}, ${seen?.texts} texts watched, prices: ${seen?.bad.slice(0, 3).join(" | ") || "none"}`,
      ];
    }
  );
  await settle(page);
  await page.close();
}

await check("active-cycles", "the address of the active cycles teaser ends on Home", a.page, async () => {
  await go(a.page, `/${WS}/active-cycles`);
  await homeReady(a.page);
  const path = new URL(a.page.url()).pathname;
  return [path === HOME, path];
});

// ---- command palette: the window (Ctrl+K) and the search of the top bar ----
const paletteItems = async (page) =>
  (await visible(page.locator("[cmdk-item]")).allInnerTexts()).map((text) => text.replaceAll(/\s+/g, " ").trim());
/** What the palette offers for `term`, without its own "no results" line. */
const searchPalette = async (page, input, term) => {
  await input.fill(term);
  // the server's answer comes after a delay of 500 ms; only then is "no results" or a command final
  await networkQuiet(page, { quietMs: 1200 });
  const items = await poll(async () => {
    const list = await paletteItems(page);
    return list.length ? list : null;
  });
  if (!items) throw new Error(`the palette shows nothing at all for "${term}"`);
  return items.filter((text) => !text.startsWith(T.noResults));
};
const PALETTES = {
  modal: async (page) => {
    await page.keyboard.press("Control+k");
    return page.locator('[role="dialog"] input[cmdk-input]');
  },
  topbar: async (page) => {
    const input = page.getByPlaceholder(T.searchCommands, { exact: true });
    await input.click();
    return input;
  },
};
for (const [kind, open] of Object.entries(PALETTES)) {
  const { page } = a;
  await check(`palette-${kind}`, `command palette (${kind}): no forum, bug report or billing`, page, async () => {
    await go(page, HOME);
    await homeReady(page);
    const input = await open(page);
    await input.waitFor();
    const docs = await searchPalette(page, input, T.openDocs);
    const shortcuts = await searchPalette(page, input, T.openShortcuts);
    const wrong = [];
    for (const term of [T.forum, "forum", T.reportBug, T.billing, "billing"])
      for (const item of await searchPalette(page, input, term)) wrong.push(`${term}: ${item}`);
    return [
      docs.some((x) => x.startsWith(T.openDocs)) &&
        shortcuts.some((x) => x.startsWith(T.openShortcuts)) &&
        wrong.length === 0,
      `found ${[...docs, ...shortcuts].join(" | ")}; unwanted: ${wrong.join(" | ") || "none"}`,
    ];
  });
}
await check("palette-settings", "command palette: the list of workspace settings has no Billing", a.page, async () => {
  const { page } = a;
  await go(page, HOME);
  await homeReady(page);
  const input = await PALETTES.modal(page);
  await input.waitFor();
  await searchPalette(page, input, T.openSettings);
  await visible(page.locator("[cmdk-item]", { hasText: T.openSettings }))
    .first()
    .click();
  await visible(page.locator("[cmdk-item]", { hasText: T.members }))
    .first()
    .waitFor();
  const items = await paletteItems(page);
  return [items.includes(T.general) && items.includes(T.members) && !items.includes(T.billing), items.join(" | ")];
});

// ---- the "..." menu of a project ----
const PROJECT_ITEMS = [T.copyLink, T.archives, T.settings];
const projectMenuResult = (items) => [
  PROJECT_ITEMS.every((name) => items.includes(name)) && !items.includes(T.publish),
  items.join(" | "),
];
const openBoard = async (page) => {
  await go(page, `/${WS}/projects/${P}/issues/`);
  await page.locator('[id^="issue_"]').first().waitFor({ state: "attached" });
  await shellReady(page);
};
await check("project-menu-sidebar", 'sidebar: the "..." of a project has no Publish', a.page, async () => {
  const { page } = a;
  await go(page, HOME);
  await homeReady(page);
  const row = projectRow(page);
  await row.hover();
  await row.getByRole("button", { name: T.projectMenu }).click();
  const items = await menuItems(page);
  await closeMenu(page);
  return projectMenuResult(items);
});
// the second menu only exists when the user sets the project navigation to tabs
const navigation = `/api/workspaces/${WS}/user-properties/`;
const before = await api(a.context, "GET", navigation);
await check("project-menu-header", 'tabbed navigation: the "..." of a project has no Publish', a.page, async () => {
  const { page } = a;
  await api(a.context, "PATCH", navigation, { navigation_control_preference: "TABBED" });
  await openBoard(page);
  // the last one: the collapsed second sidebar holds one too, outside the screen
  await page
    .locator(`xpath=//button[@aria-label="${T.projectMenu}"][not(ancestor::*[@id="main-sidebar"])]`)
    .filter({ visible: true })
    .last()
    .click();
  const items = await menuItems(page);
  await closeMenu(page);
  return projectMenuResult(items);
});
await api(a.context, "PATCH", navigation, {
  navigation_control_preference: before.navigation_control_preference,
});

// ---- links and buttons, page by page ----
/** Visible links, buttons, forms and frames that lead to Plane's own site or social pages, or name them. */
const plugs = (page) =>
  page.evaluate(() => {
    const isPlug = (value) => {
      if (/^mailto:.*plane\.so/i.test(value)) return true;
      let url;
      try {
        url = new URL(value, location.href);
      } catch {
        return false;
      }
      const host = url.hostname.replace(/^www\./, "");
      if (host === "docs.plane.so" || (host === "go.plane.so" && url.pathname.startsWith("/p-docs"))) return false;
      if (host === "github.com") return /^\/makeplane(\/|$)/i.test(url.pathname);
      return ["plane.so", "x.com", "twitter.com", "linkedin.com"].some((d) => host === d || host.endsWith(`.${d}`));
    };
    const WORDS = /star us|^community$|\bupgrade\b|\bforum\b|talk to sales|contact sales|hubungi penjualan/i;
    const shown = [...document.querySelectorAll('a, area, button, [role="button"], form[action], iframe')].filter(
      (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      }
    );
    const bad = [];
    for (const el of shown) {
      const target = el.getAttribute("href") ?? el.getAttribute("action") ?? el.getAttribute("src");
      const text = (el.innerText ?? "").trim();
      if (target && isPlug(target)) bad.push(target);
      else if (WORDS.test(text) || WORDS.test(el.getAttribute("aria-label") ?? "")) bad.push(text || el.ariaLabel);
    }
    return { count: shown.length, bad };
  });
const project = `/${WS}/settings/projects/${P}`;
/** The title of a settings page, exactly: the sidebar and the breadcrumb repeat its words outside a heading. */
const heading = (key) => async (page) => {
  const title = page.locator("h3, h6").filter({ hasText: new RegExp(`^\\s*${t(key)}\\s*$`) });
  await visible(title).first().waitFor();
};
const PAGES = {
  "links-home": ["Home", [[HOME, homeReady]]],
  "links-board": [
    "the board",
    [[`/${WS}/projects/${P}/issues/`, (page) => page.locator('[id^="issue_"]').first().waitFor({ state: "attached" })]],
  ],
  "links-features": [
    "project settings, features",
    ["cycles", "modules", "views", "pages", "intake"].map((name) => [
      `${project}/features/${name}/`,
      heading(`project_settings.features.${name}.title`),
    ]),
  ],
  "links-estimates": [
    "project settings, estimates",
    [[`${project}/estimates/`, heading("project_settings.estimates.heading")]],
  ],
  "links-profile": [
    "profile settings",
    [
      ["/settings/profile/general/", (page) => page.locator('input[name="first_name"]').waitFor()],
      ["/settings/profile/preferences/", heading("account_settings.preferences.heading")],
      ["/settings/profile/notifications/", heading("account_settings.notifications.heading")],
      ["/settings/profile/security/", heading("auth.common.password.change_password.label.default")],
      ["/settings/profile/api-tokens/", heading("account_settings.api_tokens.title")],
    ],
  ],
};
const properties = `/api/workspaces/${WS}/projects/${P}/user-properties/`;
const layoutBefore = (await api(a.context, "GET", properties)).display_filters;
await setLayout(a.context, { layout: "kanban", group_by: "state", sub_group_by: null });
for (const [id, [name, stops]] of Object.entries(PAGES)) {
  await check(id, `${name}: no link or button to Plane's site or social pages`, a.page, async () => {
    const bad = [];
    const counts = [];
    for (const [path, ready] of stops) {
      await go(a.page, path);
      await ready(a.page);
      await networkQuiet(a.page);
      await noteTitle(a.page);
      const found = await plugs(a.page);
      counts.push(found.count);
      bad.push(...found.bad.map((x) => `${path}: ${x}`));
    }
    return [counts.every((n) => n > 0) && bad.length === 0, `${counts.join(", ")} seen; ${bad.join(" | ") || "none"}`];
  });
}
await setLayout(a.context, layoutBefore);

// ---- release notes: a new sign-in has an empty storage, as a user who never opened them ----
const notes = await login(browser, "a");
notes.page.setDefaultTimeout(15000);
watchConsole(notes.page, "notes");
{
  const { page } = notes;
  const DOT = "[data-lantabura-release-notes-dot]";
  const view = visible(page.locator("[data-lantabura-release-notes]")).first();
  const openNotes = async () => {
    await helpButton(page).click();
    await visible(page.getByRole("menuitem", { name: T.whatsNew })).click();
    await view.waitFor();
  };

  await check("notes-dot", 'a dot on "?" until the release notes were opened', page, async () => {
    await go(page, HOME);
    await homeReady(page);
    const dot = visible(page.locator(DOT)).first();
    await dot.waitFor();
    const [d, h] = [await dot.boundingBox(), await helpButton(page).boundingBox()];
    const x = d.x + d.width / 2;
    const y = d.y + d.height / 2;
    const near = x >= h.x - 8 && x <= h.x + h.width + 8 && y >= h.y - 8 && y <= h.y + h.height + 8;
    return [near, `dot at ${Math.round(x)},${Math.round(y)}, button at ${Math.round(h.x)},${Math.round(h.y)}`];
  });

  const releases = () =>
    view.evaluate((el) =>
      [...el.querySelectorAll("[data-lantabura-release-note]")].map((note) => ({
        id: note.getAttribute("data-lantabura-release-note"),
        open: note.querySelector("h3 button").getAttribute("aria-expanded") === "true",
        points: note.querySelectorAll("li").length,
      }))
    );
  const more = view.locator("[data-lantabura-release-notes-more]");

  await check(
    "notes-first",
    "What's new shows 5 releases: the newest open, the others closed and empty",
    page,
    async () => {
      await openNotes();
      const list = await releases();
      return [
        list.length === 5 &&
          list[0].id === NEWEST &&
          list.every((note, i) => (i === 0 ? note.open && note.points > 0 : !note.open && note.points === 0)),
        list.map((note) => `${note.id}${note.open ? " open" : ""} ${note.points}`).join(", "),
      ];
    }
  );

  await check("notes-toggle", "a release loads its points when it is opened, and closes again", page, async () => {
    const second = view.locator("[data-lantabura-release-note]").nth(1);
    const button = second.locator("h3 button");
    await button.click();
    await second.locator("li").first().waitFor();
    const opened = await releases();
    await button.click();
    await second.locator("li").first().waitFor({ state: "detached" });
    const closed = await releases();
    return [
      opened[0].open && opened[1].open && opened[1].points > 0 && !closed[1].open && closed[1].points === 0,
      `${opened[1].id}: ${opened[1].points} point(s) open, ${closed[1].points} closed`,
    ];
  });

  await check(
    "notes-list",
    "scrolling down adds the older releases, newest first, without lb.4 and lb.7",
    page,
    async () => {
      const before = (await releases()).length;
      await view.locator("[data-lantabura-release-note]").first().hover();
      await poll(async () => {
        await page.mouse.wheel(0, 600);
        await sleep(150);
        return (await more.count()) === 0;
      });
      const ids = (await releases()).map((note) => note.id);
      const numbers = ids.map((id) => /^lb\.(\d+)(?:\.(\d+))?$/.exec(id)).map((m) => m && [Number(m[1]), +(m[2] ?? 0)]);
      const ordered = numbers.every(
        (n, i) => n && (i === 0 || numbers[i - 1][0] > n[0] || (numbers[i - 1][0] === n[0] && numbers[i - 1][1] > n[1]))
      );
      return [
        before === 5 &&
          ids.length > 5 &&
          ids.at(-1) === "lb.1" &&
          ordered &&
          !ids.includes("lb.4") &&
          !ids.includes("lb.7"),
        ids.join(", "),
      ];
    }
  );

  await check(
    "notes-more",
    "the button adds the older releases too, and the focus goes to the first of them",
    page,
    async () => {
      await page.keyboard.press("Escape");
      await view.waitFor({ state: "hidden" });
      await openNotes();
      const before = (await releases()).length;
      await more.focus();
      await page.keyboard.press("Enter");
      const focused = await poll(() =>
        page.evaluate(() =>
          document.activeElement?.closest("[data-lantabura-release-note]")?.getAttribute("data-lantabura-release-note")
        )
      );
      const list = await releases();
      return [
        before === 5 && list.length > 5 && focused === list[5].id,
        `${before}, then ${list.length}; focus on ${focused}`,
      ];
    }
  );

  await check("notes-own", "the window holds no frame and no link to plane.so", page, async () => {
    const found = await view.evaluate((el) => {
      const box = el.closest('[role="dialog"]') ?? el;
      return {
        text: box.innerText.trim().length,
        frames: box.querySelectorAll("iframe").length,
        links: [...box.querySelectorAll("a")].map((link) => link.href).filter((href) => /plane\.so/i.test(href)),
      };
    });
    return [found.text > 0 && found.frames === 0 && found.links.length === 0, JSON.stringify(found)];
  });

  await check("notes-escape", 'Escape closes the window and the focus goes back to "?"', page, async () => {
    await view.waitFor();
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "hidden" });
    const focused = await poll(() => helpButton(page).evaluate((el) => el === document.activeElement), 3000);
    return [!!focused, await page.evaluate(() => `focus on ${document.activeElement?.outerHTML.slice(0, 120)}`)];
  });

  await check("notes-seen", "the dot is gone once the notes were opened, also after a reload", page, async () => {
    await helpButton(page).waitFor();
    const atOnce = await poll(async () => (await visible(page.locator(DOT)).count()) === 0, 5000);
    await settle(page);
    await page.reload();
    await homeReady(page);
    await sleep(1000);
    const later = await visible(page.locator(DOT)).count();
    return [atOnce && later === 0, `at once ${atOnce ? "gone" : "still there"}, ${later} after the reload`];
  });

  await check("notes-mobile", "the window fits a screen of 375 px without scrolling sideways", page, async () => {
    await settle(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.reload();
    await helpButton(page).waitFor();
    await networkQuiet(page);
    await openNotes();
    await sleep(500); // the opening animation
    const found = await view.evaluate((el) => {
      const box = el.closest('[role="dialog"]') ?? el;
      const r = box.getBoundingClientRect();
      const name = (x) => `${x.tagName.toLowerCase()}.${String(x.className).slice(0, 40)}`;
      const inside = [box, ...box.querySelectorAll("*")];
      const around = [];
      for (let up = box.parentElement; up; up = up.parentElement) around.push(up);
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: innerWidth,
        scrolls: [...inside, ...around]
          .filter(
            (x) =>
              /auto|scroll/.test(getComputedStyle(x).overflowX) &&
              x.clientWidth > 0 &&
              x.scrollWidth > x.clientWidth + 1
          )
          .map(name),
        outside: inside
          .filter((x) => {
            const q = x.getBoundingClientRect();
            return q.width > 1 && q.height > 1 && (q.right > innerWidth + 1 || q.left < -1);
          })
          .map(name),
      };
    });
    return [
      found.width === 375 &&
        found.left >= 0 &&
        found.right <= 375 &&
        found.right > found.left &&
        found.scrolls.length === 0 &&
        found.outside.length === 0,
      JSON.stringify({ ...found, scrolls: found.scrolls.slice(0, 3), outside: found.outside.slice(0, 3) }),
    ];
  });
  await settle(page);
  await notes.context.close();
}

// ---- signed out ----
const signedOut = async () => {
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  watchConsole(page, "signed out");
  return { context, page };
};
/** Plane's advertising on a sign-in page. The company logos are the only drawings there of 24 px and higher and wide. */
const authPlugs = (page) =>
  page.evaluate(() => {
    const text = document.body.innerText;
    const bad = ["10,000", "Terms of Service", "Privacy Policy", "you understand and agree"].filter((x) =>
      text.includes(x)
    );
    for (const link of document.querySelectorAll("a"))
      if (/legals|terms|privacy|plane\.so/i.test(link.href)) bad.push(link.href);
    for (const svg of document.querySelectorAll("svg")) {
      const r = svg.getBoundingClientRect();
      if (r.height >= 24 && r.width >= 48) bad.push(`logo ${svg.getAttribute("viewBox")}`);
    }
    return bad;
  });
for (const [id, path] of Object.entries({ "auth-sign-in": "/", "auth-sign-up": "/sign-up/" })) {
  const { context, page } = await signedOut();
  await check(id, `${path}: no teams, logos, terms or privacy, and signing in works`, page, async () => {
    await page.goto(BASE + path);
    const submit = page.locator('button[type="submit"]');
    // an address that exists: on the sign-up page the form turns into the sign-in form, no account is made
    await page.fill('input[name="email"]', "b@example.com");
    await submit.waitFor();
    await networkQuiet(page);
    await noteTitle(page);
    const first = await authPlugs(page);
    await submit.click();
    await page.fill('input[name="password"]', PASSWORD);
    const second = await authPlugs(page);
    await submit.click();
    await page.waitForURL((url) => url.pathname.startsWith(`/${WS}`), { timeout: 60000 });
    await shellReady(page);
    const bad = [...first, ...second];
    return [bad.length === 0, `signed in; ${bad.join(" | ") || "nothing found"}`];
  });
  await settle(page);
  await context.close();
}
{
  const { context, page } = await signedOut();
  await check("auth-invitation", "an invalid invitation: no GitHub or forum, a way home", page, async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    await page.goto(`${BASE}/workspace-invitations/?invitation_id=${id}&slug=${WS}&token=none`);
    const home = visible(page.locator('a[href="/"]')).first();
    await home.waitFor();
    await networkQuiet(page);
    await noteTitle(page);
    const { bad } = await plugs(page);
    const words = await page.getByText(/github|forum|community/i).count();
    await settle(page);
    await home.click();
    await page.locator('input[name="email"]').waitFor();
    return [bad.length === 0 && words === 0, `${bad.join(" | ") || "none"}, ${words} text(s); the link leads home`];
  });
  await settle(page);
  await context.close();
}

// ---- what a tab and a link preview show ----
await check("meta-title", "no page title carries Plane's slogan", a.page, async () => {
  const bad = titles.filter((title) => !title.trim() || /simple, extensible|open-source/i.test(title));
  return [titles.length > 5 && bad.length === 0, `${titles.length} titles; ${bad.join(" | ") || "none"}`];
});
await check("meta-html", "the served HTML has no preview image, address or account of Plane", a.page, async () => {
  const bad = [];
  for (const path of ["/", HOME, "/sign-up/"]) {
    const html = await (await a.context.request.get(BASE + path)).text();
    if (!/<title>Plane<\/title>/.test(html)) bad.push(`${path}: title is not "Plane"`);
    for (const x of ["og:image", "og:url", "twitter:site", "app.plane.so"])
      if (html.includes(x)) bad.push(`${path}: ${x}`);
  }
  return [bad.length === 0, bad.join(" | ") || "none"];
});

await settle(a.page);
await settle(b.page);
record("9-console", "no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" || "));
console.log(JSON.stringify(results));
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
