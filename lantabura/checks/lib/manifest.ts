/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export const FEATURES = ["R1", "R-ID", "R2", "R3", "UX", "infra"] as const;
export type Feature = (typeof FEATURES)[number];

export type Touchpoint = {
  /** Exactly one of `file` and `glob`. */
  file?: string;
  glob?: string;
  markers: number;
  feature: Feature;
  purpose: string;
  assumes: string[];
  verify: string;
  /** false: left out of the porting-signal percentage (default true). */
  signal: boolean;
};

export type Dependency = {
  file: string;
  feature: Feature;
  used_by: string;
  symbols: string[];
  purpose: string;
};

export type Manifest = { fork_owned: string[]; touchpoints: Touchpoint[]; dependencies: Dependency[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Parse and validate the manifest. Throws an Error that lists every problem found. */
export function parseManifest(text: string): Manifest {
  const raw: unknown = Bun.YAML.parse(text);
  const problems: string[] = [];
  if (!isObj(raw)) throw new Error("manifest: top level must be a mapping");

  const owned = raw.fork_owned;
  if (!isStrings(owned)) problems.push("fork_owned must be a list of strings");

  const touchpoints: Touchpoint[] = [];
  const rawTps = raw.touchpoints;
  if (!Array.isArray(rawTps)) problems.push("touchpoints must be a list");
  else
    rawTps.forEach((t: unknown, i) => {
      const where = isObj(t) ? `touchpoints[${i}] (${String(t.file ?? t.glob)})` : `touchpoints[${i}]`;
      if (!isObj(t)) return void problems.push(`${where}: must be a mapping`);
      if ((t.file === undefined) === (t.glob === undefined)) problems.push(`${where}: give exactly one of file, glob`);
      if (typeof t.markers !== "number" || !Number.isInteger(t.markers) || t.markers < 0)
        problems.push(`${where}: markers must be a non-negative integer`);
      if (!FEATURES.includes(t.feature as Feature))
        problems.push(`${where}: feature must be one of ${FEATURES.join(", ")}`);
      for (const f of ["purpose", "verify"] as const)
        if (typeof t[f] !== "string" || String(t[f]).trim() === "") problems.push(`${where}: ${f} is required`);
      if (!isStrings(t.assumes) || t.assumes.length === 0) problems.push(`${where}: assumes must be a non-empty list`);
      if (t.signal !== undefined && typeof t.signal !== "boolean") problems.push(`${where}: signal must be true/false`);
      touchpoints.push({ ...(t as unknown as Touchpoint), signal: t.signal !== false });
    });

  const dependencies: Dependency[] = [];
  const rawDeps = raw.dependencies ?? [];
  if (!Array.isArray(rawDeps)) problems.push("dependencies must be a list");
  else
    rawDeps.forEach((d: unknown, i) => {
      const where = isObj(d) ? `dependencies[${i}] (${String(d.file)})` : `dependencies[${i}]`;
      if (!isObj(d)) return void problems.push(`${where}: must be a mapping`);
      if (typeof d.file !== "string") problems.push(`${where}: file is required`);
      if (!isStrings(d.symbols) || d.symbols.length === 0) problems.push(`${where}: symbols must be a non-empty list`);
      if (!FEATURES.includes(d.feature as Feature))
        problems.push(`${where}: feature must be one of ${FEATURES.join(", ")}`);
      dependencies.push(d as unknown as Dependency);
    });

  const seen = new Set<string>();
  for (const t of touchpoints) {
    const key = t.file ?? t.glob ?? "";
    if (seen.has(key)) problems.push(`duplicate touchpoint ${key}`);
    seen.add(key);
  }
  if (problems.length > 0) throw new Error(`manifest is invalid:\n  - ${problems.join("\n  - ")}`);
  return { fork_owned: owned as string[], touchpoints, dependencies };
}

/** `**` matches across directories, `*` within one path segment. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Path is owned by the fork: equal to an entry, or below an entry that ends with "/". */
export function isForkOwned(file: string, owned: string[]): boolean {
  return owned.some((o) => (o.endsWith("/") ? file.startsWith(o) : file === o));
}
