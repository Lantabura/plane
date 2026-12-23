/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, test } from "bun:test";
import {
  checkBillingAccess,
  checkDeactivateText,
  checkDormant,
  checkHelpCommands,
  checkImporters,
  checkLinks,
  checkMarketingConsent,
  checkMetadata,
  checkNames,
  checkPublish,
  checkRedirects,
  checkStubs,
  countLinks,
  importersOf,
  importGraph,
  parseBaseline,
  parseImports,
  stripComments,
} from "../lib/branding";
import type { Sources } from "../lib/branding";

const C = "apps/web/components";
const map = (files: Record<string, string>): Sources => new Map(Object.entries(files));

/** `files` with one text replaced in one file; fails when the text is not there. */
function edit(files: Record<string, string>, file: string, from: string, to: string): Sources {
  expect(files[file]).toContain(from);
  return map({ ...files, [file]: files[file]!.replace(from, to) });
}
const without = (files: Record<string, string>, file: string) =>
  map(Object.fromEntries(Object.entries(files).filter(([f]) => f !== file)));

describe("stripComments", () => {
  test("drops line, block and JSX comments, keeps line numbers", () => {
    expect(stripComments("a // x\n/* y\nz */ b\n{/* c */}")).toBe("a \n\n b\n{}");
  });
  test("keeps // in strings, templates, regex literals and JSX text", () => {
    for (const s of ['"https://plane.so"', "`${a}//b`", "x = /['\"]\\/\\/*/;", "<p>https://plane.so</p>"])
      expect(stripComments(s)).toBe(s);
  });
  test("an apostrophe in JSX text does not hide a comment", () => {
    expect(stripComments("<p>Don't</p> // plane.so\n<p>it' s</p>\n// plane.so")).toBe("<p>Don't</p> \n<p>it' s</p>\n");
  });
});

describe("imports", () => {
  test("parseImports: names, default, namespace, type, re-export, dynamic, multi-line", () => {
    const refs = parseImports(
      `import D, { a as b, type T } from "./one";\nimport * as N from "./two";\nexport * from "./three";\n` +
        `import {\n  x,\n} from "./four";\nconst L = lazy(() => import("./five"));\nimport "./six";`
    );
    expect(refs.map((r) => [r.spec, r.names])).toEqual([
      ["./one", ["a", "T", "default"]],
      ["./two", ["*"]],
      ["./three", ["*"]],
      ["./four", ["x"]],
      ["./five", ["*"]],
      ["./six", []],
    ]);
  });

  const files = {
    [`${C}/license/index.ts`]: `export * from "./modal";`,
    [`${C}/license/modal.tsx`]: `export function PriceModal() {}`,
    [`${C}/license/card.tsx`]: `import { PriceModal } from "./modal";`,
    [`${C}/shared/index.ts`]: `export * from "../license";\nexport * from "./time";`,
    [`${C}/shared/time.ts`]: `export const Time = 1;`,
    [`${C}/alias.tsx`]: `import { PriceModal } from "@/components/license/modal";`,
    [`${C}/relative.tsx`]: `import { PriceModal } from "./license";`,
    [`${C}/barrel.tsx`]: `import { PriceModal } from "@/components/shared";`,
    [`${C}/lazy.tsx`]: `const P = lazy(() => import("@/components/shared"));`,
    [`${C}/time.tsx`]: `import { Time } from "@/components/shared";`,
  };
  const all = [`${C}/alias.tsx`, `${C}/barrel.tsx`, `${C}/lazy.tsx`, `${C}/relative.tsx`, `${C}/shared/index.ts`];

  test("importersOf: alias, relative, barrel and dynamic; not its own folder, not another name of the barrel", () => {
    expect(importersOf(importGraph(map(files)), `${C}/license/`)).toEqual(all);
  });
  test("checkImporters: equal set passes; new, vanished importer and vanished component fail", () => {
    const importers = Object.fromEntries(all.map((f) => [f, "why"]));
    const component = { path: `${C}/license/`, what: "prices", importers };
    expect(checkImporters(map(files), [component])).toEqual([]);
    const { [`${C}/barrel.tsx`]: _, ...fewer } = importers;
    expect(checkImporters(map(files), [{ ...component, importers: fewer }])).toEqual([
      expect.stringContaining(`${C}/barrel.tsx now imports ${C}/license/ (prices): hide it`),
    ]);
    expect(checkImporters(map(files), [{ ...component, importers: { ...importers, "x.tsx": "why" } }])).toEqual([
      expect.stringContaining("x.tsx no longer imports"),
    ]);
    expect(checkImporters(map(files), [{ path: `${C}/gone.tsx`, what: "x", importers: {} }])).toEqual([
      expect.stringContaining("gone.tsx (x) is gone"),
    ]);
  });
  test("checkImporters: no import at all is an error", () => {
    expect(checkImporters(map({ [`${C}/a.tsx`]: "" }), [])).toEqual([expect.stringContaining("parser is broken")]);
  });
  test("checkNames: a new commercial file, a vanished one, nothing found", () => {
    const base = {
      components: [{ path: `${C}/license/`, what: "x", importers: {} }],
      other_files: { [`${C}/billing/page.tsx`]: "why" },
      links: [],
    };
    const ok = { [`${C}/license/modal.tsx`]: "", [`${C}/billing/page.tsx`]: "", [`${C}/project/protect.tsx`]: "" };
    expect(checkNames(map(ok), base)).toEqual([]);
    expect(checkNames(map({ ...ok, [`${C}/wiki/upgrade-flow.tsx`]: "" }), base)).toEqual([
      expect.stringContaining("upgrade-flow.tsx is new"),
    ]);
    expect(checkNames(without(ok, `${C}/billing/page.tsx`), base)).toEqual([expect.stringContaining("is gone")]);
    expect(checkNames(map({ [`${C}/a.tsx`]: "" }), base)).toEqual([expect.stringContaining("file list is broken")]);
  });
});

describe("links", () => {
  test("countLinks: hosts, paths, mail, social, regex escapes and constants", () => {
    expect(
      countLinks(
        `"https://docs.plane.so/a" "https://docs.plane.so/b" "https://plane.so/pricing?x=1" "mailto:support@plane.so"
         "https://github.com/makeplane/plane" "https://x.com/planepowers" "https://discord.gg/x" /linkedin\\.com/
         TALK_TO_SALES_URL SUBSCRIPTION_WEBPAGE_URLS plane.sort_order airplane.so marketing_or_growth`
      )
    ).toEqual({
      "plane.so/pricing": 1,
      "support@plane.so": 1,
      "github.com/makeplane/plane": 1,
      "x.com/planepowers": 1,
      "discord.gg": 1,
      "linkedin.com": 1,
      TALK_TO_SALES_URL: 1,
      SUBSCRIPTION_WEBPAGE_URLS: 1,
    });
  });

  const links = [{ file: "a.tsx", mentions: { "forum.plane.so": 1 }, reason: "docs" }];
  const docs = `"https://forum.plane.so"`;
  test("the baseline passes; a new file, a higher count and another address fail", () => {
    expect(checkLinks(map({ "a.tsx": docs }), links)).toEqual({ errors: [], warnings: [] });
    expect(checkLinks(map({ "a.tsx": docs, "b.tsx": docs }), links).errors).toEqual([
      expect.stringContaining("b.tsx mentions forum.plane.so 1x (baseline 0)"),
    ]);
    expect(checkLinks(map({ "a.tsx": docs + docs }), links).errors).toHaveLength(1);
    const swapped = checkLinks(map({ "a.tsx": `"https://plane.so/pricing"` }), links);
    expect(swapped.errors).toEqual([expect.stringContaining("plane.so/pricing")]);
    expect(swapped.warnings).toHaveLength(1);
  });
  test("a lower count and a vanished file only warn; nothing at all is an error", () => {
    const two = [
      { ...links[0]!, mentions: { "forum.plane.so": 2 } },
      { ...links[0]!, file: "gone.tsx" },
    ];
    const r = checkLinks(map({ "a.tsx": docs }), two);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([expect.stringContaining("fewer than 2"), expect.stringContaining("gone.tsx is gone")]);
    expect(checkLinks(map({ "a.tsx": "" }), []).errors).toEqual([expect.stringContaining("parser is broken")]);
  });
});

test("countLinks: other accounts and translation keys count, the documentation does not", () => {
  expect(
    countLinks(
      `t("common.upgrade_cta.talk_to_sales") t('contact_sales') "https://x.com/someone" "https://box.com/a" "upgrading"
       "https://docs.plane.so/a" "https://go.plane.so/p-docs" "https://go.plane.so/p-changelog"`
    )
  ).toEqual({
    "common.upgrade_cta.talk_to_sales": 1,
    contact_sales: 1,
    "x.com/someone": 1,
    "go.plane.so/p-changelog": 1,
  });
});

test("checkNames: packages, camel case and more names", () => {
  const base = { components: [], other_files: {}, links: [] };
  const files = ["packages/blocks/src/upgradeModal.tsx", `${C}/workspace/paywall.tsx`, `${C}/community/join.tsx`];
  expect(checkNames(map(Object.fromEntries(files.map((f) => [f, ""]))), base)).toHaveLength(3);
  // work items have subscriptions too
  expect(checkNames(map({ [files[0]!]: "", [`${C}/issues/subscription.tsx`]: "" }), base)).toHaveLength(1);
});

describe("dormant teasers", () => {
  const bulk = `const isBulkOperationsEnabled = useBulkOperationStatus();\n<X disabled={!isBulkOperationsEnabled || isEpic} />`;
  const HOOK = "apps/web/hooks/use-bulk-operation-status.ts";
  const FLAGS = "apps/web/hooks/use-editor-flagging.ts";
  const LIST = `${C}/issues/issue-layouts/list/default.tsx`;
  const FEATURES = `${C}/project/settings/features-list.tsx`;
  const NAV = "packages/constants/src/workspace.ts";
  const ITEM = `${C}/workspace/sidebar/extended-sidebar-item.tsx`;
  const MENU = `${C}/workspace/sidebar/workspace-menu.tsx`;
  const ESTIMATES = `${C}/estimates/create/stage-one.tsx`;
  const PROFILE = `${C}/onboarding/steps/profile/root.tsx`;
  const files: Record<string, string> = {
    [HOOK]: "export const useBulkOperationStatus = () => false;",
    [`${C}/gantt-chart/chart/main-content.tsx`]: bulk,
    [LIST]: bulk,
    [`${C}/issues/issue-layouts/spreadsheet/spreadsheet-view.tsx`]: bulk,
    [FEATURES]: "const PROJECT_FEATURES_LIST = {\n  cycles: { isPro: false },\n  pages: { isPro: false },\n};",
    [FLAGS]: `export const useEditorFlagging = (_p: P): R => ({\n  document: { disabled: ["ai", "x"], flagged: [] },\n  liteText: { disabled: ["ai"], flagged: [] },\n});`,
    [NAV]: `export const WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS = { views: { key: "views" } };`,
    [ITEM]: `{item.key === "active_cycles" && (\n  <div className="x">\n    <UpgradeBadge />`,
    [MENU]: "export const SidebarWorkspaceMenu = 1;",
    [ESTIMATES]: "if (!isEnabled) return null;\nreturn <UpgradeBadge />;",
    [PROFILE]: "{!instanceConfig?.is_self_managed && (\n  <MarketingConsent />\n)}",
  };
  test("the state of v1.5.1 passes", () => expect(checkDormant(map(files))).toEqual([]));
  test.each([
    [HOOK, "() => false", "() => useFlag()", "bulk operations upgrade banner"],
    [LIST, "!isBulkOperationsEnabled || ", "", "bulk operations upgrade banner"],
    [FEATURES, "pages: { isPro: false }", "pages: { isPro: true }", "isPro is true"],
    [FEATURES, "PROJECT_FEATURES_LIST", "FEATURES", "no isPro found"],
    [FLAGS, `disabled: ["ai"]`, "disabled: []", 'no longer disables "ai"'],
    [FLAGS, "useEditorFlagging", "useFlags", "list found"],
    [NAV, `key: "views"`, `key: "active_cycles"`, "mentions active cycles"],
    [NAV, "WORKSPACE_SIDEBAR_DYNAMIC", "SIDEBAR", "no sidebar navigation items"],
    [ITEM, "<UpgradeBadge />", "<UpgradeBadge /><UpgradeBadge />", "shows an UpgradeBadge"],
    [ESTIMATES, "if (!isEnabled) return null;", "", "paid estimate system"],
    [PROFILE, "!instanceConfig?.is_self_managed", "true", "MarketingConsent"],
  ])("%s: %s -> %s", (file, from, to, message) => {
    expect(checkDormant(edit(files, file, from, to))).toEqual([expect.stringContaining(message)]);
  });
  test("a new importer of SidebarWorkspaceMenu, and any missing file", () => {
    const importer = {
      [`${C}/sidebar.tsx`]: `import { SidebarWorkspaceMenu } from "./workspace/sidebar/workspace-menu";`,
    };
    expect(checkDormant(map({ ...files, ...importer }))).toEqual([expect.stringContaining("sidebar.tsx now imports")]);
    for (const file of Object.keys(files))
      expect(checkDormant(without(files, file))).toEqual([expect.stringContaining(`${file}: is gone`)]);
  });
});

const loader = (to: string) => `export const clientLoader = ({ params }) => {\n  throw replace(\`${to}\`);\n};`;
const use = (name: string) => `import { ${name} } from "@/lantabura/branding/hidden";`;
const command = (id: string) => `{ id: "${id}", action: () => { open("x"); }, isVisible: () => false }`;
const text = (s?: string) => ({ deactivate_your_account_description: s });

describe("hides in place", () => {
  test("billing access", () => {
    const f = "packages/constants/src/settings/workspace.ts";
    const files = {
      [f]: `{ members: { access: [A] }, "billing-and-plans": { href: "/b", access: [] }, x: { access: [A] } }`,
    };
    expect(checkBillingAccess(map(files))).toEqual([]);
    expect(checkBillingAccess(edit(files, f, "access: []", "access: [A]"))).toEqual([
      expect.stringContaining("visible again"),
    ]);
    expect(checkBillingAccess(edit(files, f, "billing-and-plans", "plans"))).toEqual([
      expect.stringContaining("no billing-and-plans entry"),
    ]);
  });

  test("redirects", () => {
    const ws = "(all)/[workspaceSlug]";
    const billing = `${ws}/(settings)/settings/(workspace)/billing/page.tsx`;
    const cycles = `${ws}/(projects)/active-cycles/page.tsx`;
    const routes = "apps/web/app/routes/core.ts";
    const home = "apps/web/lantabura/branding/redirect-to-home.ts";
    const files = {
      [routes]: `route(\n  ":workspaceSlug/settings/billing",\n  "./${billing}"\n), route(":workspaceSlug/active-cycles", "./${cycles}")`,
      [`apps/web/app/${billing}`]: `export { clientLoader } from "@/lantabura/branding/redirect-to-general-settings";`,
      [`apps/web/app/${cycles}`]: `export { clientLoader } from "@/lantabura/branding/redirect-to-home";`,
      "apps/web/lantabura/branding/redirect-to-general-settings.ts": loader("/${params.workspaceSlug}/settings/"),
      [home]: loader("/${params.workspaceSlug}/"),
    };
    expect(checkRedirects(map(files))).toEqual([]);
    expect(checkRedirects(edit(files, `apps/web/app/${billing}`, "export {", "import {"))).toEqual([
      expect.stringContaining("the redirect is gone"),
    ]);
    expect(checkRedirects(edit(files, home, "throw replace", "return x"))).toEqual([
      expect.stringContaining("no longer redirects"),
    ]);
    expect(checkRedirects(edit(files, routes, "active-cycles/page.tsx", "cycles-v2/page.tsx"))).toEqual([
      expect.stringContaining("instead of"),
    ]);
    expect(checkRedirects(edit(files, routes, ":workspaceSlug/active-cycles", ":workspaceSlug/x"))).toHaveLength(1);
    expect(checkRedirects(map({ ...files, [routes]: "" }))).toEqual([expect.stringContaining("no route found")]);
  });

  test("stubs", () => {
    const hidden = "apps/web/lantabura/branding/hidden.tsx";
    const top = `${C}/navigation/top-navigation-root.tsx`;
    const files = {
      [top]: use("StarUsOnGitHubLink"),
      [`${C}/sidebar/sidebar-wrapper.tsx`]: use("WorkspaceEditionBadge"),
      [`${C}/auth-screens/auth-base.tsx`]: use("AuthFooter"),
      [`${C}/account/auth-forms/auth-root.tsx`]: use("TermsAndConditions"),
      [hidden]:
        "function Hidden() { return null; }\nexport { Hidden as StarUsOnGitHubLink, Hidden as WorkspaceEditionBadge, Hidden as AuthFooter };\nexport function TermsAndConditions() { return null; }",
    };
    expect(checkStubs(map(files))).toEqual([]);
    expect(checkStubs(edit(files, top, "@/lantabura/branding/hidden", "@/app/star-us-link"))).toEqual([
      expect.stringContaining("does not import StarUsOnGitHubLink"),
    ]);
    expect(checkStubs(edit(files, hidden, "return null", "return <Star />"))).toEqual([
      expect.stringContaining("renders something"),
    ]);
    expect(checkStubs(edit(files, hidden, "Hidden as AuthFooter", ""))).toEqual([
      expect.stringContaining("does not export AuthFooter"),
    ]);
  });

  test("help commands", () => {
    const f = `${C}/power-k/config/help-commands.ts`;
    const files = {
      [f]: `[{ id: "docs", isVisible: () => true }, ${command("join_forum")}, ${command("report_bug")}]`,
    };
    expect(checkHelpCommands(map(files))).toEqual([]);
    const visible = command("report_bug").replace("false", "true");
    expect(checkHelpCommands(edit(files, f, command("report_bug"), visible))).toEqual([
      expect.stringContaining("report_bug is visible again"),
    ]);
    expect(checkHelpCommands(edit(files, f, "join_forum", "join_chat"))).toEqual([
      expect.stringContaining("no command join_forum"),
    ]);
  });

  test("publish project", () => {
    const features = "apps/web/lantabura/branding/features.ts";
    const menu = `${C}/menu.tsx`;
    const files = {
      [features]: "export const PUBLISH_PROJECT_ENABLED: boolean = false;",
      [menu]: `<Menu>\n{PUBLISH_PROJECT_ENABLED && isAdmin && (\n  <MenuItem icon={<Icon icon={A} />} label={t("publish_project")} />\n)}\n</Menu>`,
    };
    const unguarded = [expect.stringContaining('menu.tsx: line 3 shows "Publish project" without a guard')];
    expect(checkPublish(map(files))).toEqual([]);
    expect(checkPublish(edit(files, features, "= false", "= true"))).toEqual([
      expect.stringContaining("must be false"),
    ]);
    expect(checkPublish(edit(files, menu, "PUBLISH_PROJECT_ENABLED && ", ""))).toEqual(unguarded);
    expect(checkPublish(edit(files, menu, "&& isAdmin &&", "&& isAdmin || isOwner &&"))).toEqual(unguarded);
    expect(checkPublish(edit(files, menu, "</Menu>", `{isAdmin && t("publish_project")}</Menu>`))).toEqual([
      expect.stringContaining("line 5"),
    ]);
    expect(checkPublish(edit(files, menu, "publish_project", "share"))).toEqual([
      expect.stringContaining('no "publish_project" label'),
    ]);
  });

  test("marketing consent", () => {
    const step = `${C}/onboarding/steps/profile/root.tsx`;
    const root = `${C}/onboarding/steps/root.tsx`;
    const files = {
      [step]:
        "const defaultValues: Partial<T> = { a: 1, has_marketing_email_consent: false };\nexport const ProfileSetupStep = 1;",
      [root]: `import { ProfileSetupStep } from "./profile/root";`,
    };
    expect(checkMarketingConsent(map(files))).toEqual([]);
    expect(checkMarketingConsent(edit(files, step, "consent: false", "consent: true"))).toEqual([
      expect.stringContaining("defaultValues must hold"),
      expect.stringContaining("to true"),
    ]);
    expect(checkMarketingConsent(edit(files, root, "./profile/root", "./other"))).toEqual([
      expect.stringContaining("nobody imports this step"),
    ]);
  });

  test("page metadata", () => {
    const f = "apps/web/app/root.tsx";
    const files = {
      [f]: `const APP_TITLE = "Plane";\nexport const meta: M = () => [{ title: APP_TITLE }, { property: "og:title", content: APP_TITLE }];`,
    };
    expect(checkMetadata(map(files))).toEqual([]);
    for (const [from, to, message] of [
      [`"Plane"`, `"Plane | Simple"`, "without the slogan"],
      ["{ title: APP_TITLE }", `{ content: "https://app.plane.so/" }`, `holds "plane.so"`],
      ["{ title: APP_TITLE }", "{ content: SITE_DESCRIPTION }", `holds "SITE_DESCRIPTION"`],
      ["export const meta", "const other", "no `export const meta`"],
    ] as const)
      expect(checkMetadata(edit(files, f, from, to))).toEqual([expect.stringContaining(message)]);
  });

  test("deactivate account text", () => {
    expect(checkDeactivateText({ en: text("Once deactivated, ask."), id: text("Setelah itu") })).toEqual([]);
    expect(checkDeactivateText({ en: text("and be billed for"), id: text("tidak ditagih") })).toHaveLength(2);
    expect(checkDeactivateText({ en: text() })).toEqual([expect.stringContaining("is missing")]);
  });

  test("a missing file is an error for every rule", () => {
    for (const check of [
      checkBillingAccess,
      checkRedirects,
      checkStubs,
      checkHelpCommands,
      checkPublish,
      checkMetadata,
    ])
      expect(check(map({})).length).toBeGreaterThan(0);
    expect(checkMarketingConsent(map({})).length).toBeGreaterThan(0);
  });
});

describe("parseBaseline", () => {
  const good = `
components:
  - { path: a.tsx, what: badge, importers: { b.tsx: dormant } }
other_files: { c.tsx: route }
links:
  - { file: d.tsx, mentions: { docs.plane.so: 1 }, reason: docs }
`;
  test("reads the three lists", () => {
    const b = parseBaseline(good);
    expect(b.components[0]!.importers).toEqual({ "b.tsx": "dormant" });
    expect(b.links[0]!.mentions).toEqual({ "docs.plane.so": 1 });
  });
  test.each([
    ["dormant", '""', "b.tsx needs a reason"],
    ["reason: docs", 'reason: ""', "reason is required"],
    ["docs.plane.so: 1", "docs.plane.so: 0", "positive count"],
    ["links:", "link:", "links must be a non-empty list"],
    ["links:", "links:\n  - { file: d.tsx, mentions: { x: 1 }, reason: y }", "listed twice"],
  ])("rejects %s -> %s", (from, to, message) => {
    expect(() => parseBaseline(good.replace(from, to))).toThrow(message);
  });
});
