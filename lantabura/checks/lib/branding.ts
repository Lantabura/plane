/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { posix } from "node:path";

/** Repo path -> source text without comments. */
export type Sources = Map<string, string>;

export type Component = {
  /** A file, or a folder that ends with "/". */
  path: string;
  what: string;
  /** Importing file -> why that is fine. */
  importers: Record<string, string>;
};
export type LinkEntry = { file: string; mentions: Record<string, number>; reason: string };
export type Baseline = { components: Component[]; other_files: Record<string, string>; links: LinkEntry[] };

const BASELINE = "lantabura/checks/branding.yml";
const HIDE = "hide it the way lantabura/ui-ux/FEEDBACK-3.md describes";

// ---------------------------------------------------------------- baseline

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Parse and validate the baseline. Throws an Error that lists every problem found. */
export function parseBaseline(text: string): Baseline {
  const raw: unknown = Bun.YAML.parse(text);
  if (!isObj(raw)) throw new Error("branding baseline: top level must be a mapping");
  const problems: string[] = [];
  const reasons = (where: string, v: unknown): Record<string, string> => {
    if (!isObj(v)) problems.push(`${where}: must be a mapping of file to reason`);
    else
      for (const [file, why] of Object.entries(v)) if (!isText(why)) problems.push(`${where}: ${file} needs a reason`);
    return isObj(v) ? (v as Record<string, string>) : {};
  };
  const list = (key: string): Record<string, unknown>[] => {
    const v = raw[key];
    if (Array.isArray(v) && v.length > 0 && v.every(isObj)) return v;
    problems.push(`${key} must be a non-empty list of mappings`);
    return [];
  };
  const unique = (key: string, names: string[]) => {
    const seen = new Set<string>();
    for (const n of names) {
      if (seen.has(n)) problems.push(`${key}: ${n} is listed twice`);
      seen.add(n);
    }
  };

  const components = list("components").map((c, i): Component => {
    const where = `components[${i}] (${String(c.path)})`;
    if (!isText(c.path)) problems.push(`${where}: path is required`);
    if (!isText(c.what)) problems.push(`${where}: what is required`);
    return { path: String(c.path), what: String(c.what), importers: reasons(`${where}.importers`, c.importers) };
  });
  const links = list("links").map((l, i): LinkEntry => {
    const where = `links[${i}] (${String(l.file)})`;
    if (!isText(l.file)) problems.push(`${where}: file is required`);
    if (!isText(l.reason)) problems.push(`${where}: reason is required`);
    const m = l.mentions;
    if (!isObj(m) || !Object.values(m).every((n) => typeof n === "number" && Number.isInteger(n) && n > 0))
      problems.push(`${where}: mentions must map an address or constant to a positive count`);
    return { file: String(l.file), mentions: (isObj(m) ? m : {}) as Record<string, number>, reason: String(l.reason) };
  });
  const other_files = reasons("other_files", raw.other_files);
  unique(
    "components",
    components.map((c) => c.path)
  );
  unique(
    "links",
    links.map((l) => l.file)
  );
  if (problems.length > 0) throw new Error(`branding baseline is invalid:\n  - ${problems.join("\n  - ")}`);
  return { components, other_files, links };
}

// ---------------------------------------------------------------- source text

/** What stands before a regex literal. Not `}`: in JSX a `/` after it closes a tag. */
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{;]|\breturn)\s*$/;

/**
 * Index just after the string, template or regex literal that starts at `i`, or `i` when none starts there. An
 * apostrophe inside a word (JSX text: "Don't") starts nothing, and a quote never runs past its line, so one odd
 * character cannot hide the rest of the file.
 */
function skipLiteral(src: string, i: number): number {
  const c = src[i];
  if (c === '"' || c === "'") {
    if (c === "'" && /\w/.test(src[i - 1] ?? "")) return i;
    for (let j = i + 1; j < src.length && src[j] !== "\n"; j++) {
      if (src[j] === "\\") j++;
      else if (src[j] === c) return j + 1;
    }
    return i;
  }
  if (c === "`") {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === "\\") j++;
      else if (src[j] === "`") return j + 1;
      else if (src[j] === "$" && src[j + 1] === "{") {
        const end = closing(src, j + 1);
        if (end < 0) return i;
        j = end;
      }
    }
    return i;
  }
  if (c === "/" && !/[/*]/.test(src[i + 1] ?? "") && REGEX_BEFORE.test(src.slice(Math.max(0, i - 40), i))) {
    let inClass = false;
    for (let j = i + 1; j < src.length && src[j] !== "\n"; j++) {
      if (src[j] === "\\") j++;
      else if (src[j] === "[") inClass = true;
      else if (src[j] === "]") inClass = false;
      else if (src[j] === "/" && !inClass) return j + 1;
    }
  }
  return i;
}

/** Index of the bracket that closes the one at `open`, or -1. Brackets in literals do not count. */
export function closing(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const next = skipLiteral(src, i);
    if (next > i) {
      i = next - 1;
      continue;
    }
    if ("{[(".includes(src[i]!)) depth++;
    else if ("}])".includes(src[i]!) && --depth === 0) return i;
  }
  return -1;
}

/** Source without comments; line breaks stay. `://` in JSX text is an address, not a comment. */
export function stripComments(src: string): string {
  let out = "";
  for (let i = 0; i < src.length; ) {
    const next = skipLiteral(src, i);
    if (next > i) {
      out += src.slice(i, next);
      i = next;
    } else if (src.startsWith("//", i) && src[i - 1] !== ":") {
      const end = src.indexOf("\n", i);
      i = end < 0 ? src.length : end;
    } else if (src.startsWith("/*", i)) {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) return out + src.slice(i);
      out += src.slice(i, end + 2).replace(/[^\n]/g, "");
      i = end + 2;
    } else out += src[i++];
  }
  return out;
}

/** The bracketed text after the first match of `start` (which must end at the bracket), brackets included. */
export function blockAfter(src: string, start: RegExp): string | undefined {
  const m = start.exec(src);
  if (!m) return undefined;
  const open = m.index + m[0].length - 1;
  const end = closing(src, open);
  return end < 0 ? undefined : src.slice(open, end + 1);
}

// ---------------------------------------------------------------- a. importers

type ImportRef = { spec: string; names: string[]; reexport: Map<string, string> | "*" | undefined };

/** Static imports, re-exports and `import("...")`. Names: "default", "*" (whole module) or the exported name. */
export function parseImports(src: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const m of src.matchAll(/\b(import|export)\s+(?:type\s+)?([\w$*\s{},]+?)\s*\bfrom\s*["']([^"']+)["']/g)) {
    const [, kind, clause, spec] = m as unknown as [string, string, string, string];
    const braces = /\{([^}]*)\}/.exec(clause)?.[1] ?? "";
    const pairs = braces
      .split(",")
      .map((x) => x.trim().replace(/^type\s+/, ""))
      .filter(Boolean)
      .map((x) => x.split(/\s+as\s+/));
    const names = pairs.map((p) => p[0]!);
    const rest = clause.replace(/\{[^}]*\}/, "").trim();
    if (rest.includes("*")) names.push("*");
    if (kind === "import" && /^[\w$]/.test(rest)) names.push("default");
    const reexport =
      kind === "import" ? undefined : rest === "*" ? "*" : new Map(pairs.map((p) => [p[1] ?? p[0]!, p[0]!]));
    refs.push({ spec, names, reexport });
  }
  for (const m of src.matchAll(/\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g))
    refs.push({ spec: m[1]!, names: ["*"], reexport: undefined });
  for (const m of src.matchAll(/\bimport\s*["']([^"']+)["']/g))
    refs.push({ spec: m[1]!, names: [], reexport: undefined });
  return refs;
}

const WEB = "apps/web/";
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"];

/** Repo path of an import in apps/web (`@/...` or relative), or undefined for a package or an asset. */
export function resolveImport(from: string, spec: string, has: (file: string) => boolean): string | undefined {
  const base = spec.startsWith("@/")
    ? posix.join(WEB, spec.slice(2))
    : /^\.\.?(?:\/|$)/.test(spec)
      ? posix.join(posix.dirname(from), spec)
      : undefined;
  if (base === undefined) return undefined;
  const clean = base.replace(/\/$/, "");
  return EXTENSIONS.map((e) => clean + e).find(has);
}

/** For every file in apps/web, the files its imports lead to, through barrel files, for the imported names only. */
export function importGraph(sources: Sources): Map<string, Set<string>> {
  const files = [...sources.keys()].filter((f) => f.startsWith(WEB) && /\.[jt]sx?$/.test(f));
  const has = (f: string) => sources.has(f);
  const refs = new Map(
    files.map((f) => [
      f,
      parseImports(sources.get(f)!).map(({ spec, names, reexport }) => ({
        names,
        reexport,
        to: resolveImport(f, spec, has),
      })),
    ])
  );
  const declares = (file: string, name: string) => {
    const src = sources.get(file) ?? "";
    if (name === "default") return /\bexport\s+default\b/.test(src);
    const id = name.replace(/\$/g, "\\$&");
    return (
      new RegExp(
        `\\bexport\\s+(?:declare\\s+|abstract\\s+|async\\s+)*(?:const|let|var|function\\*?|class|type|interface|enum)\\s+${id}(?![\\w$])`
      ).test(src) || new RegExp(`\\bexport\\s*(?:type\\s*)?\\{[^}]*(?<![\\w$])${id}\\s*(?:,|\\})(?!\\s*from)`).test(src)
    );
  };
  /** Files that `name` of `file` comes from; undefined when `file` does not provide it. */
  const origins = (file: string, name: string, seen: Set<string>): Set<string> | undefined => {
    if (seen.has(`${file}#${name}`)) return undefined;
    seen.add(`${file}#${name}`);
    const out = refs.get(file) ?? [];
    const found = new Set([file]);
    if (name === "*") {
      for (const r of out)
        if (r.reexport && r.to)
          for (const n of r.reexport === "*" ? ["*"] : r.reexport.values())
            for (const o of origins(r.to, n, seen) ?? [r.to]) found.add(o);
      return found;
    }
    for (const r of out) {
      const original = r.reexport instanceof Map ? r.reexport.get(name) : undefined;
      if (original === undefined || !r.to) continue;
      for (const o of origins(r.to, original, seen) ?? [r.to]) found.add(o);
      return found;
    }
    if (declares(file, name)) return found;
    for (const r of out) {
      if (r.reexport !== "*" || !r.to) continue;
      const sub = origins(r.to, name, seen);
      if (sub) return new Set([...found, ...sub]);
    }
    return undefined;
  };
  const graph = new Map<string, Set<string>>();
  for (const [file, list] of refs) {
    const reached = new Set<string>();
    for (const r of list) {
      if (!r.to) continue;
      reached.add(r.to);
      // A name nobody seems to export: count everything behind the barrel, rather than miss a component.
      for (const n of r.names)
        for (const o of origins(r.to, n, new Set()) ?? origins(r.to, "*", new Set()) ?? []) reached.add(o);
    }
    graph.set(file, reached);
  }
  return graph;
}

const inside = (file: string, target: string) => (target.endsWith("/") ? file.startsWith(target) : file === target);

/** Files outside `target` (a file or a folder) that import something of it. */
export const importersOf = (graph: Map<string, Set<string>>, target: string): string[] =>
  [...graph]
    .filter(([file, reached]) => !inside(file, target) && [...reached].some((r) => inside(r, target)))
    .map(([file]) => file)
    .toSorted();

export function checkImporters(sources: Sources, components: Component[]): string[] {
  const errors: string[] = [];
  const graph = importGraph(sources);
  if (![...graph.values()].some((r) => r.size > 0)) return ["no import found in apps/web: the import parser is broken"];
  for (const c of components) {
    if (![...sources.keys()].some((f) => inside(f, c.path))) {
      errors.push(`${c.path} (${c.what}) is gone: find its new path or name, then update ${BASELINE}`);
      continue;
    }
    const now = importersOf(graph, c.path);
    for (const f of now)
      if (!Object.hasOwn(c.importers, f))
        errors.push(`${f} now imports ${c.path} (${c.what}): ${HIDE}, or list it in ${BASELINE} with a reason`);
    for (const f of Object.keys(c.importers))
      if (!now.includes(f)) errors.push(`${f} no longer imports ${c.path}: remove it from ${BASELINE}`);
  }
  return errors;
}

/** Words in a file or folder name that announce commercial interface. Not "subscription": work items have those. */
const COMMERCIAL_NAME =
  /(?:^|[-_/])(?:upgrades?|upsell|billing|pricing|paid|licen[sc]e|trial|edition|star-us|pro|sales|marketing|checkout|promo|promotion|product-updates|changelog|whats-new|terms-and-conditions|bulk-operations?|plans?|paywall|seats?|community|forum)(?=$|[-_./])/i;

const kebab = (name: string) => name.replace(/([a-z\d])([A-Z])/g, "$1-$2");

/** Finds commercial components that upstream adds under a new name. */
export function checkNames(sources: Sources, baseline: Baseline): string[] {
  const errors: string[] = [];
  const named = [...sources.keys()].filter(
    (f) =>
      !f.startsWith(`${WEB}lantabura/`) && COMMERCIAL_NAME.test(kebab(f.replace(/^(?:apps|packages)\/[^/]+\//, "")))
  );
  if (named.length === 0) return ["no file with a commercial name found: the file list is broken"];
  for (const f of named)
    if (!baseline.components.some((c) => inside(f, c.path)) && !Object.hasOwn(baseline.other_files, f))
      errors.push(
        `${f} is new and its name looks commercial: ${HIDE} and add it to components in ${BASELINE}, or to other_files with a reason`
      );
  for (const f of Object.keys(baseline.other_files))
    if (!named.includes(f)) errors.push(`${f} (other_files) is gone: remove it from ${BASELINE}`);
  return errors;
}

// ---------------------------------------------------------------- b. links

const ADDRESSES = new RegExp(
  [
    String.raw`[\w.+-]+@plane\\?\.so\b`,
    String.raw`(?:[\w-]+\.)*(?<![\w-])plane\\?\.so\b(?:\/[\w./-]*)?`,
    String.raw`github\\?\.com\\?\/makeplane(?:\/[\w./-]*)?`,
    String.raw`planepowers`,
    String.raw`linkedin\\?\.com`,
    String.raw`(?<![\w.-])(?:x|twitter)\.com\/\w+`,
    String.raw`discord\\?\.(?:com|gg)`,
  ].join("|"),
  "gi"
);
const CONSTANTS =
  /\b(?:TALK_TO_SALES_URL|MARKETING_[A-Z_]+|SUBSCRIPTION_[A-Z_]*URLS?|SUPPORT_EMAIL|WEBSITE_URL|(?:SPACE_)?(?:SITE_(?:NAME|TITLE|DESCRIPTION|KEYWORDS|URL)|TWITTER_USER_NAME))\b/g;

/** Translation keys whose text sells or promotes, for a button without an address. */
const TEXT_KEYS = /(?<=["'`])[\w.]*(?:upgrade|talk_to_sales|contact_sales|forum|star_us)[\w.]*(?=["'`])/g;
/** The documentation is kept on purpose. */
const DOCUMENTATION = /^(?:docs\.plane\.so|go\.plane\.so\/p-docs)(?:\/|$)/;

/** Addresses, constants and translation keys of Plane's own promotion in a source text, with their counts. */
export function countLinks(src: string): Record<string, number> {
  const addresses = [...src.matchAll(ADDRESSES)]
    .map(([m]) =>
      m
        .replaceAll("\\", "")
        .toLowerCase()
        .replace(/[./]+$/, "")
    )
    .filter((address) => !DOCUMENTATION.test(address));
  const counts: Record<string, number> = {};
  const named = [CONSTANTS, TEXT_KEYS].flatMap((re) => [...src.matchAll(re)].map(([m]) => m));
  for (const key of [...addresses, ...named]) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}

export function checkLinks(sources: Sources, links: LinkEntry[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const known = new Map(links.map((l) => [l.file, l.mentions]));
  let found = 0;
  for (const [file, src] of sources) {
    const now = countLinks(src);
    found += Object.keys(now).length;
    const old = known.get(file);
    for (const [what, n] of Object.entries(now)) {
      const before = old?.[what] ?? 0;
      if (n > before)
        errors.push(
          `${file} mentions ${what} ${n}x (baseline ${before}): ${HIDE}, or list it in ${BASELINE} with a reason`
        );
    }
    for (const [what, before] of Object.entries(old ?? {}))
      if ((now[what] ?? 0) < before)
        warnings.push(`${file} mentions ${what} ${now[what] ?? 0}x, fewer than ${before}: lower it in ${BASELINE}`);
  }
  for (const file of known.keys()) if (!sources.has(file)) warnings.push(`${file} is gone: remove it from ${BASELINE}`);
  if (found === 0) errors.push("no address of Plane found anywhere: the link parser is broken");
  return { errors, warnings };
}

// ---------------------------------------------------------------- c. dormant teasers, d. hides in place

/** Runs `check` on a file that must exist. `check` returns the problem, or undefined when all is well. */
function on(sources: Sources, file: string, check: (src: string) => string | undefined): string[] {
  const src = sources.get(file);
  const problem = src === undefined ? "is gone: find where it moved and update this rule" : check(src);
  return problem === undefined ? [] : [`${file}: ${problem}`];
}

const FEATURES_LIST = "apps/web/components/project/settings/features-list.tsx";
const PROFILE_STEP = "apps/web/components/onboarding/steps/profile/root.tsx";
const NAVIGATION = "packages/constants/src/workspace.ts";
const MENU = "apps/web/components/workspace/sidebar/workspace-menu.tsx";
const EXTENDED_ITEM = "apps/web/components/workspace/sidebar/extended-sidebar-item.tsx";
const ESTIMATES = "apps/web/components/estimates/create/stage-one.tsx";
const BULK_LAYOUTS = [
  "apps/web/components/gantt-chart/chart/main-content.tsx",
  "apps/web/components/issues/issue-layouts/list/default.tsx",
  "apps/web/components/issues/issue-layouts/spreadsheet/spreadsheet-view.tsx",
];

/** Teasers that upstream ships switched off, and that the fork therefore left alone. */
export function checkDormant(sources: Sources): string[] {
  const errors = [
    ...on(sources, "apps/web/hooks/use-bulk-operation-status.ts", (src) =>
      /export const useBulkOperationStatus = \(\) => false;/.test(src)
        ? undefined
        : "useBulkOperationStatus no longer returns just false, so the bulk operations upgrade banner can appear: hide IssueBulkOperationsRoot"
    ),
    ...BULK_LAYOUTS.flatMap((file) =>
      on(sources, file, (src) =>
        /isBulkOperationsEnabled = useBulkOperationStatus\(\)/.test(src) &&
        /disabled=\{!isBulkOperationsEnabled\b/.test(src)
          ? undefined
          : "selection no longer depends on useBulkOperationStatus, so the bulk operations upgrade banner can appear: hide IssueBulkOperationsRoot"
      )
    ),
    ...on(sources, FEATURES_LIST, (src) => {
      const block = blockAfter(src, /PROJECT_FEATURES_LIST\b[^=]*=\s*\{/);
      const flags = [...(block ?? "").matchAll(/\bisPro:\s*([^,}\n]+)/g)].map((m) => m[1]!.trim());
      if (flags.length === 0) return "no isPro found in PROJECT_FEATURES_LIST: upstream changed it, update this rule";
      return flags.every((f) => f === "false")
        ? undefined
        : `isPro is ${flags.find((f) => f !== "false")} for a project feature: hide the feature and its Pro badge`;
    }),
    ...on(sources, "apps/web/hooks/use-editor-flagging.ts", (src) => {
      const body = blockAfter(src, /useEditorFlagging\b[\s\S]*?=>\s*\(/);
      const lists = [...(body ?? "").matchAll(/\bdisabled:\s*(\[[^\]]*\])/g)].map((m) => m[1]!);
      if (lists.length === 0) return "no `disabled: [...]` list found: upstream changed it, update this rule";
      return lists.every((l) => l.includes('"ai"'))
        ? undefined
        : `an editor no longer disables "ai" (${lists.find((l) => !l.includes('"ai"'))}): keep Plane AI off, or ask the owner`;
    }),
    ...on(sources, NAVIGATION, (src) =>
      /WORKSPACE_SIDEBAR_\w*NAVIGATION_ITEMS\b/.test(src)
        ? undefined
        : "no sidebar navigation items found: upstream moved them, update this rule"
    ),
    ...on(sources, EXTENDED_ITEM, (src) => {
      const badges = src.split("<UpgradeBadge").length - 1;
      const guarded = /\{item\.key === "active_cycles" && \(\s*<div[^>]*>\s*<UpgradeBadge \/>/.test(src) ? 1 : 0;
      return badges <= guarded ? undefined : "shows an UpgradeBadge for more than active_cycles: hide the badge";
    }),
    ...on(sources, ESTIMATES, (src) => {
      const guard = src.indexOf("if (!isEnabled) return null;");
      return guard >= 0 && guard < src.indexOf("<UpgradeBadge")
        ? undefined
        : "a paid estimate system is no longer skipped before its UpgradeBadge: hide it";
    }),
    ...on(sources, PROFILE_STEP, (src) =>
      src.split("<MarketingConsent").length - 1 ===
      [...src.matchAll(/\{!instanceConfig\?\.is_self_managed && \(\s*<MarketingConsent/g)].length
        ? undefined
        : "MarketingConsent is no longer limited to Plane Cloud: hide the box"
    ),
  ];
  for (const [file, src] of sources)
    if (file.startsWith("packages/constants/src/") && /active[_-]cycles/.test(src))
      errors.push(`${file}: mentions active cycles, a teaser of a paid feature: hide the item (its URL leads to Home)`);
  errors.push(...on(sources, MENU, () => undefined));
  for (const f of importersOf(importGraph(sources), MENU))
    errors.push(`${f} now imports ${MENU}, whose items all carry a Pro badge: hide the badge or the menu`);
  return errors;
}

const BRANDING = "apps/web/lantabura/branding/";
const APP = "apps/web/app/";
const WORKSPACE_PAGES = "(all)/[workspaceSlug]";

/** Pages whose URL is redirected by a re-exported clientLoader. */
const REDIRECTS = [
  {
    url: ":workspaceSlug/settings/billing",
    page: `${WORKSPACE_PAGES}/(settings)/settings/(workspace)/billing/page.tsx`,
    loader: "redirect-to-general-settings",
    target: "/${params.workspaceSlug}/settings/",
  },
  {
    url: ":workspaceSlug/active-cycles",
    page: `${WORKSPACE_PAGES}/(projects)/active-cycles/page.tsx`,
    loader: "redirect-to-home",
    target: "/${params.workspaceSlug}/",
  },
];

/** Upstream callers that import an empty component instead of the commercial one. */
const STUBS: [file: string, name: string][] = [
  ["apps/web/components/navigation/top-navigation-root.tsx", "StarUsOnGitHubLink"],
  ["apps/web/components/sidebar/sidebar-wrapper.tsx", "WorkspaceEditionBadge"],
  ["apps/web/components/auth-screens/auth-base.tsx", "AuthFooter"],
  ["apps/web/components/account/auth-forms/auth-root.tsx", "TermsAndConditions"],
];

export function checkRedirects(sources: Sources): string[] {
  const routeFiles = [...sources].filter(([f]) => /^apps\/web\/app\/routes\/[\w-]+\.ts$/.test(f));
  const routes = routeFiles.flatMap(([, src]) =>
    [...src.matchAll(/\broute\(\s*"([^"]+)",\s*"([^"]+)"/g)].map((m) => ({ url: m[1]!, page: m[2]! }))
  );
  if (routes.length === 0)
    return ["apps/web/app/routes: no route found, upstream changed the format, update this rule"];
  const errors: string[] = [];
  for (const { url, page, loader, target } of REDIRECTS) {
    const pages = routes.filter((r) => r.url === url).map((r) => r.page.replace(/^\.\//, ""));
    if (pages.length !== 1 || pages[0] !== page)
      errors.push(
        `apps/web/app/routes: ${url} leads to [${pages.join(", ")}] instead of ${page}: put the redirect on the page that is live and update this rule`
      );
    errors.push(
      ...on(sources, APP + page, (src) =>
        src.includes(`export { clientLoader } from "@/lantabura/branding/${loader}"`)
          ? undefined
          : `the redirect is gone: add export { clientLoader } from "@/lantabura/branding/${loader}"`
      ),
      ...on(sources, `${BRANDING}${loader}.ts`, (src) =>
        /export const clientLoader\b/.test(src) && src.includes(`throw replace(\`${target}\`)`)
          ? undefined
          : `clientLoader no longer redirects to ${target}`
      )
    );
  }
  return errors;
}

export function checkStubs(sources: Sources): string[] {
  return [
    ...STUBS.flatMap(([file, name]) =>
      on(sources, file, (src) =>
        parseImports(src).some((r) => r.spec === "@/lantabura/branding/hidden" && r.names.includes(name))
          ? undefined
          : `does not import ${name} from "@/lantabura/branding/hidden": swap the import again`
      )
    ),
    ...on(sources, `${BRANDING}hidden.tsx`, (src) => {
      const missing = STUBS.map(([, name]) => name).filter(
        (n) => !new RegExp(`export function ${n}\\b|\\bHidden as ${n}\\b`).test(src)
      );
      if (missing.length > 0) return `does not export ${missing.join(", ")}`;
      const returns = [...src.matchAll(/\breturn\b\s*([^;]*);/g)].map((m) => m[1]);
      return returns.length > 0 && returns.every((r) => r === "null") ? undefined : "a stub renders something";
    }),
  ];
}

export function checkBillingAccess(sources: Sources): string[] {
  return on(sources, "packages/constants/src/settings/workspace.ts", (src) => {
    const block = blockAfter(src, /"billing-and-plans":\s*\{/);
    if (block === undefined) return "no billing-and-plans entry found: upstream changed it, update this rule";
    return /\baccess:\s*\[\s*\]/.test(block) ? undefined : "billing-and-plans is visible again: set `access: []`";
  });
}

export function checkHelpCommands(sources: Sources): string[] {
  const file = "apps/web/components/power-k/config/help-commands.ts";
  return ["join_forum", "report_bug"].flatMap((id) =>
    on(sources, file, (src) => {
      const at = src.indexOf(`id: "${id}"`);
      const open = src.lastIndexOf("{", at);
      if (at < 0 || open < 0)
        return `no command ${id} found: upstream renamed it, hide the new one and update this rule`;
      return /\bisVisible: \(\) => false\b/.test(src.slice(open, closing(src, open)))
        ? undefined
        : `the command ${id} is visible again: set \`isVisible: () => false\``;
    })
  );
}

/** Text of a block at its own level: what stands in nested brackets and literals is dropped. */
function topLevel(block: string): string {
  let out = "";
  for (let i = 1; i < block.length; i++) {
    const next = skipLiteral(block, i);
    if (next > i) i = next - 1;
    else if ("{[(".includes(block[i]!)) {
      const end = closing(block, i);
      if (end < 0) break;
      i = end;
    } else out += block[i];
  }
  return out;
}

/** True when `at` lies in a `{PUBLISH_PROJECT_ENABLED && ...}` expression without an `||` or `?` that goes around it. */
function isPublishGuarded(src: string, at: number): boolean {
  for (const m of src.matchAll(/\{\s*PUBLISH_PROJECT_ENABLED\s*&&/g)) {
    const end = closing(src, m.index);
    if (m.index < at && at < end) return !/\|\||\?(?!\.)|,/.test(topLevel(src.slice(m.index, end)));
  }
  return false;
}

export function checkPublish(sources: Sources): string[] {
  const errors = on(sources, `${BRANDING}features.ts`, (src) =>
    /export const PUBLISH_PROJECT_ENABLED(?:: boolean)? = false;/.test(src)
      ? undefined
      : "PUBLISH_PROJECT_ENABLED must be false"
  );
  let uses = 0;
  for (const [file, src] of sources) {
    if (!file.startsWith(WEB)) continue;
    for (const m of src.matchAll(/["'`]publish_project["'`]/g)) {
      uses++;
      if (!isPublishGuarded(src, m.index))
        errors.push(
          `${file}: line ${src.slice(0, m.index).split("\n").length} shows "Publish project" without a guard: wrap it in {PUBLISH_PROJECT_ENABLED && ...}`
        );
    }
  }
  if (uses === 0) errors.push('no "publish_project" label found in apps/web: upstream renamed it, update this rule');
  return errors;
}

export function checkMarketingConsent(sources: Sources): string[] {
  const errors = on(sources, PROFILE_STEP, (src) => {
    const defaults = blockAfter(src, /\bdefaultValues\b[^=]*=\s*\{/);
    return defaults && /\bhas_marketing_email_consent: false\b/.test(defaults)
      ? undefined
      : "defaultValues must hold `has_marketing_email_consent: false`, or new users consent to Plane's marketing e-mail";
  });
  for (const [file, src] of sources)
    if (file.startsWith(WEB) && /\bhas_marketing_email_consent: true\b/.test(src))
      errors.push(`${file}: sets has_marketing_email_consent to true: set it to false`);
  if (sources.has(PROFILE_STEP) && importersOf(importGraph(sources), PROFILE_STEP).length === 0)
    errors.push(`${PROFILE_STEP}: nobody imports this step, so onboarding uses another one: update this rule`);
  return errors;
}

export function checkMetadata(sources: Sources): string[] {
  return on(sources, `${APP}root.tsx`, (src) => {
    if (!/\bconst APP_TITLE = "Plane";/.test(src)) return 'APP_TITLE must be "Plane", without the slogan';
    if (blockAfter(src, /\bexport const meta\b[^=]*=\s*\(\)\s*=>\s*\[/) === undefined)
      return "no `export const meta` found: upstream changed it, update this rule";
    const promo =
      /plane\.so|planepowers|open-source|project management|\bSITE_[A-Z]+|og:(?:image|description|url)|twitter:|"keywords"/i.exec(
        src
      );
    return promo ? `the page metadata holds "${promo[0]}" again: remove it` : undefined;
  });
}

/** Parsed `common.json` per locale. Only the source text and the fork's language are read; the rest follows them. */
export function checkDeactivateText(locales: Record<string, unknown>): string[] {
  return Object.entries(locales).flatMap(([locale, data]) => {
    const text = isObj(data) ? data.deactivate_your_account_description : undefined;
    const where = `packages/i18n/src/locales/${locale}/common.json: deactivate_your_account_description`;
    if (!isText(text)) return [`${where} is missing: upstream renamed it, update this rule`];
    return /\bbill|tagih/i.test(text) ? [`${where} talks about billing again: remove those words`] : [];
  });
}

export const checkHides = (sources: Sources): string[] => [
  ...checkBillingAccess(sources),
  ...checkRedirects(sources),
  ...checkStubs(sources),
  ...checkHelpCommands(sources),
  ...checkPublish(sources),
  ...checkMarketingConsent(sources),
  ...checkMetadata(sources),
];
