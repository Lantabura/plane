/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A small reader for Django model classes (apps/api/plane/db/models/*.py). It is a text scanner,
// not a Python parser: it understands exactly what Plane's models use (class bases, `name = <...>Field(`
// at class level, `db_column`, `class Meta` with `db_table` / `abstract`).

export type ModelClass = {
  name: string;
  bases: string[];
  /** Explicit `db_table`, if any. */
  table?: string;
  abstract: boolean;
  /** Own columns: column name -> field name. */
  columns: Map<string, string>;
  file: string;
};

const RELATIONAL = /^(ForeignKey|OneToOneField)$/;
const FIELD_TYPE = /(Field|ForeignKey)$/; // ManyToManyField is a join table, not a column
const NOT_A_COLUMN = /^ManyToManyField$/;

/** Bases of `class X(A, B.C):`, which can continue over several lines. */
function parseBases(lines: string[], at: number): string[] {
  const first = lines[at]!;
  const open = first.indexOf("(");
  if (open < 0) return [];
  let text = first.slice(open + 1);
  for (let j = at + 1; !text.includes(")") && j < lines.length; j++) text += lines[j];
  return text
    .split(")")[0]!
    .split(",")
    .map((b) => b.trim().split(".").pop() ?? "")
    .filter(Boolean);
}

function fillClass(cls: ModelClass, body: string[]) {
  let inMeta = false;
  for (let i = 0; i < body.length; i++) {
    const line = body[i]!;
    if (/^ {4}class Meta\b/.test(line)) {
      inMeta = true;
      continue;
    }
    if (inMeta) {
      if (/^ {4}\S/.test(line)) inMeta = false;
      else {
        const table = /^ {8}db_table\s*=\s*["'](\w+)["']/.exec(line);
        if (table) cls.table = table[1];
        if (/^ {8}abstract\s*=\s*True/.test(line)) cls.abstract = true;
        continue;
      }
    }
    const field = /^ {4}(\w+)\s*=\s*(?:\w+\.)*(\w+)\(/.exec(line);
    if (!field || !FIELD_TYPE.test(field[2]!) || NOT_A_COLUMN.test(field[2]!)) continue;
    // The statement runs until the next class-level line.
    let stmt = line;
    for (let j = i + 1; j < body.length && !/^ {4}\S/.test(body[j]!); j++) stmt += `\n${body[j]}`;
    const dbColumn = /db_column\s*=\s*["'](\w+)["']/.exec(stmt)?.[1];
    const column = dbColumn ?? (RELATIONAL.test(field[2]!) ? `${field[1]}_id` : field[1]!);
    cls.columns.set(column, field[1]!);
  }
}

export function parseModelClasses(file: string, text: string): ModelClass[] {
  const lines = text.split("\n");
  const classes: ModelClass[] = [];
  let current: { cls: ModelClass; body: string[] } | undefined;
  const flush = () => {
    if (current) {
      fillClass(current.cls, current.body);
      classes.push(current.cls);
    }
    current = undefined;
  };
  lines.forEach((line, i) => {
    const header = /^class\s+(\w+)/.exec(line);
    if (header) {
      flush();
      current = {
        cls: { name: header[1]!, bases: parseBases(lines, i), abstract: false, columns: new Map(), file },
        body: [],
      };
    } else if (current) {
      if (/^\S/.test(line) && !/^[#)\]}]/.test(line)) flush();
      else current.body.push(line);
    }
  });
  flush();
  return classes;
}

/** Table name of a model: `db_table`, else Django's default `<app>_<model>` with app `db`. */
export const tableOf = (cls: ModelClass) => cls.table ?? `db_${cls.name.toLowerCase()}`;

/** All columns of a class including those inherited from known base classes. */
export function allColumns(cls: ModelClass, byName: Map<string, ModelClass>, seen = new Set<string>()): Set<string> {
  const cols = new Set(cls.columns.keys());
  seen.add(cls.name);
  for (const base of cls.bases) {
    const parent = byName.get(base);
    if (parent && !seen.has(base)) for (const c of allColumns(parent, byName, seen)) cols.add(c);
  }
  return cols;
}

/** Concrete models by table name. A table claimed by two classes keeps the last one. */
export function modelsByTable(classes: ModelClass[]): Map<string, ModelClass> {
  const tables = new Map<string, ModelClass>();
  for (const c of classes) if (!c.abstract) tables.set(tableOf(c), c);
  return tables;
}
