// What the Postgres and SQLite introspections share: defaults, CHECK folding, tables that belong to tools.
import { type ParsedCheck, readCheck } from "../check-parse";
import type { NormColumn, NormTable, ReportEntry } from "../types";

/** Tables a tool or the generator keeps in the user's database; they are not resources. */
export const TOOL_TABLES: readonly [RegExp, string][] = [
  [/^__drizzle_migrations$/, "drizzle-kit's migration journal"],
  [/^_prisma_migrations$/, "Prisma's migration journal"],
  [/^alembic_version$/, "Alembic's version table"],
  [/^(knex_migrations|knex_migrations_lock)$/, "Knex's migration journal"],
  [/^(schema_migrations|ar_internal_metadata|django_migrations|flyway_schema_history)$/, "a migration tool's journal"],
  [/^codegen_webhook_outbox$/, "the generator's own webhook outbox"],
  [/^(spatial_ref_sys|geometry_columns|geography_columns)$/, "PostGIS bookkeeping"],
];

export const toolTable = (name: string): string | undefined => TOOL_TABLES.find(([re]) => re.test(name))?.[1];

const CAST = String.raw`(?:::[A-Za-z_][\w ."]*(?:\([^)]*\))?(?:\[\])*)?`;

/** A default as a literal, or the database's expression for one that is not a literal. */
export function parseDefault(expr: string, kind: NormColumn["type"]): { value?: string | number | boolean; expr?: string } {
  let e = expr.trim();
  for (let i = 0; i < 4 && /^\((.*)\)$/s.test(e) && balanced(e.slice(1, -1)); i++) e = e.slice(1, -1).trim();
  const str = new RegExp(`^'((?:[^']|'')*)'${CAST}$`, "s").exec(e);
  if (str) {
    const v = str[1]!.replace(/''/g, "'");
    if (kind === "integer" || kind === "number") return /^-?\d+(\.\d+)?$/.test(v) ? { value: Number(v) } : { expr };
    if (kind === "boolean") return /^(t|true|1)$/i.test(v) ? { value: true } : /^(f|false|0)$/i.test(v) ? { value: false } : { expr };
    return { value: v };
  }
  const n = new RegExp(`^\\(?(-?\\d+(?:\\.\\d+)?)\\)?${CAST}$`).exec(e);
  if (n) {
    const v = Number(n[1]);
    if (kind === "boolean") return v === 1 ? { value: true } : v === 0 ? { value: false } : { expr };
    return kind === "string" ? { value: n[1]! } : { value: v };
  }
  if (/^true$/i.test(e)) return { value: true };
  if (/^false$/i.test(e)) return { value: false };
  if (new RegExp(`^null${CAST}$`, "i").test(e)) return {};
  return { expr };
}

function balanced(s: string): boolean {
  let d = 0;
  let q = false;
  for (const c of s) {
    if (c === "'") q = !q;
    else if (!q && c === "(") d++;
    else if (!q && c === ")" && --d < 0) return false;
  }
  return d === 0;
}

/** Applies one table's CHECK constraints to its columns; what is not understood goes to the table's notes. */
export function foldChecks(table: NormTable, checks: { name?: string; text: string }[]): void {
  const byName = new Map(table.columns.map((c) => [c.name.toLowerCase(), c]));
  for (const ck of checks) {
    const { parsed, leftovers } = readCheck(ck.text);
    for (const p of parsed) {
      const col = byName.get(p.column.toLowerCase());
      if (!col) {
        leftovers.push(`${p.column} (not a column of this table)`);
        continue;
      }
      if (!applyCheck(col, p)) leftovers.push(describe(p));
    }
    const label = ck.name ? `CHECK ${ck.name}` : "CHECK";
    for (const l of leftovers)
      table.notes.push({ level: "unmapped", where: table.name, message: `${label} \`${l}\` is not a bound or a value list the spec can express; the database keeps enforcing it.` });
  }
}

const describe = (p: ParsedCheck): string => (p.kind === "values" ? `${p.column} IN (${p.value.map((v) => `'${v}'`).join(", ")})` : `${p.column} ${p.kind} ${p.value}`);

function applyCheck(col: NormColumn, p: ParsedCheck): boolean {
  const numeric = col.type === "integer" || col.type === "number";
  switch (p.kind) {
    case "min":
    case "exclusiveMin":
    case "max":
    case "exclusiveMax": {
      if (!numeric) return false;
      const key = p.kind;
      const cur = col[key];
      const lower = key === "min" || key === "exclusiveMin";
      col[key] = cur === undefined ? p.value : lower ? Math.max(cur, p.value) : Math.min(cur, p.value);
      return true;
    }
    case "minLength":
      if (col.type !== "string") return false;
      col.minLength = col.minLength === undefined ? p.value : Math.max(col.minLength, p.value);
      return true;
    case "maxLength":
      if (col.type !== "string") return false;
      col.maxLength = col.maxLength === undefined ? p.value : Math.min(col.maxLength, p.value);
      return true;
    case "values":
      if (col.type !== "string") return false;
      col.values = col.values ? col.values.filter((v) => p.value.includes(v)) : [...new Set(p.value)];
      return true;
  }
}

export const note = (where: string, message: string, level: ReportEntry["level"] = "info"): ReportEntry => ({ level, where, message });
