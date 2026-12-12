/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Reads apps/api/plane/bgtasks/issue_activities_task.py as text and lists every
// `IssueActivity(... field=..., verb=...)` it builds.

export type Expr =
  /** The argument is absent: the column is NULL. */
  | { kind: "null" }
  | { kind: "literal"; values: string[] }
  /** `"estimate_" + x`: everything that starts with the prefix. */
  | { kind: "prefix"; prefix: string }
  /** A relation type read at run time (`requested_data.get("relation_type")`, `inverse_relation`, ...). */
  | { kind: "relation" }
  | { kind: "dynamic"; text: string };

export type ActivityWrite = { line: number; field: Expr; verb: Expr };

/** Index of the `)` that closes the `(` at `open`, skipping strings. -1 when unbalanced. */
export function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'") {
      const q = c;
      for (i++; i < text.length && text[i] !== q; i++) if (text[i] === "\\") i++;
    } else if (c === "#") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Split call arguments at top-level commas. */
export function splitArgs(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i++) {
    const c = args[i]!;
    if (c === '"' || c === "'") {
      const q = c;
      for (i++; i < args.length && args[i] !== q; i++) if (args[i] === "\\") i++;
    } else if (c === "#") {
      while (i < args.length && args[i] !== "\n") i++;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      parts.push(args.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(args.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const stringLiterals = (text: string) =>
  [...text.matchAll(/(?<![\w])(?:"([^"\\]*)"|'([^'\\]*)')/g)].map((m) => m[1] ?? m[2] ?? "");

export function classify(expr: string | undefined): Expr {
  if (expr === undefined) return { kind: "null" };
  const text = expr.replace(/#.*$/gm, "").replace(/\s+/g, " ").trim();
  const whole = /^(?:"([^"\\]*)"|'([^'\\]*)')$/.exec(text);
  if (whole) return { kind: "literal", values: [whole[1] ?? whole[2] ?? ""] };
  const prefix = /^(?:"([^"\\]*)"|'([^'\\]*)')\s*\+/.exec(text);
  if (prefix) return { kind: "prefix", prefix: prefix[1] ?? prefix[2] ?? "" };
  if (/relation_type|inverse_relation/.test(text)) return { kind: "relation" };
  // `"a" if cond else "b"`: only literals around plain names
  if (/^(?:"[^"]*"|'[^']*')\s+if\s+[\w.()\s=!<>"']+\s+else\s+(?:"[^"]*"|'[^']*')$/.test(text))
    return { kind: "literal", values: stringLiterals(text) };
  return { kind: "dynamic", text };
}

export function extractActivityWrites(py: string): ActivityWrite[] {
  const writes: ActivityWrite[] = [];
  const re = /\bIssueActivity(?:\.objects\.create)?\(/g;
  for (const m of py.matchAll(re)) {
    const open = m.index! + m[0].length - 1;
    const close = matchParen(py, open);
    if (close < 0) continue;
    const named = new Map<string, string>();
    for (const arg of splitArgs(py.slice(open + 1, close))) {
      const kv = /^(\w+)\s*=\s*([\s\S]+)$/.exec(arg);
      if (kv) named.set(kv[1]!, kv[2]!);
    }
    // Skip queries and other uses that are not a write of a new row (no verb and no comment).
    if (!named.has("verb") && !named.has("comment")) continue;
    writes.push({
      line: py.slice(0, m.index).split("\n").length,
      field: classify(named.get("field")),
      verb: classify(named.get("verb")),
    });
  }
  return writes;
}

/** Every relation name: the keys and values of the inverse mapping, the choices and their pairs. */
export function relationNames(mapperPy: string, issuePy: string): string[] {
  const names = new Set<string>();
  const mapper = /def get_inverse_relation[\s\S]*?relation_mapping\s*=\s*\{([\s\S]*?)\}/.exec(mapperPy)?.[1] ?? "";
  for (const s of stringLiterals(mapper)) names.add(s);
  const choices = /class IssueRelationChoices[\s\S]*?(?=\n\S)/.exec(issuePy)?.[0] ?? "";
  for (const m of choices.matchAll(/=\s*"(\w+)"\s*,\s*"/g)) names.add(m[1]!);
  const pairs = /_RELATION_PAIRS\s*=\s*\(([\s\S]*?)\n\)/.exec(issuePy)?.[1] ?? "";
  for (const s of stringLiterals(pairs)) names.add(s);
  return [...names].toSorted();
}

/** Values of `class EstimateType(TextChoices)` in apps/api/plane/db/models/estimate.py. */
export function estimateTypes(estimatePy: string): string[] {
  const body = /class EstimateType[\s\S]*?(?=\n\S|$)/.exec(estimatePy)?.[0] ?? "";
  return [...body.matchAll(/=\s*"(\w+)"\s*,\s*"/g)].map((m) => m[1]!);
}

export type FieldUse = { field: string; verbs: Set<string>; lines: number[] };

/** Resolve every write to concrete field names (and the verbs written with them). */
export function resolveFields(
  writes: ActivityWrite[],
  relations: string[],
  mapped: readonly string[],
  estimate: string[] = []
): { uses: Map<string, FieldUse>; unresolved: { line: number; text: string }[] } {
  const uses = new Map<string, FieldUse>();
  const unresolved: { line: number; text: string }[] = [];
  const add = (field: string, w: ActivityWrite) => {
    const use = uses.get(field) ?? { field, verbs: new Set<string>(), lines: [] };
    use.lines.push(w.line);
    if (w.verb.kind === "literal") for (const v of w.verb.values) use.verbs.add(v);
    else use.verbs.add(w.verb.kind === "dynamic" ? "<dynamic>" : `<${w.verb.kind}>`);
    uses.set(field, use);
  };
  for (const w of writes) {
    const f = w.field;
    if (f.kind === "null") add("", w);
    else if (f.kind === "literal") for (const v of f.values) add(v, w);
    else if (f.kind === "relation") for (const r of relations) add(r, w);
    else if (f.kind === "prefix") {
      // `"estimate_" + type`: one field per estimate type. Without a known list, fall back to the mapped fields.
      const hit =
        f.prefix === "estimate_" && estimate.length > 0
          ? estimate.map((t) => f.prefix + t)
          : mapped.filter((m) => m.startsWith(f.prefix));
      for (const m of hit.length > 0 ? hit : [`${f.prefix}*`]) add(m, w);
    } else unresolved.push({ line: w.line, text: f.text });
  }
  return { uses, unresolved };
}

/** Topic names of `export type Topic = | "a" | "b"` in apps/realtime/src/types.ts. */
export function parseTopicUnion(typesTs: string): string[] {
  const body = /export type Topic\s*=([\s\S]*?);/.exec(typesTs)?.[1] ?? "";
  return [...body.matchAll(/"([\w]+)"/g)].map((m) => m[1]!);
}
