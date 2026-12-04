// Postgres introspection through the catalogs. `drizzle-kit pull` would give TypeScript we would have to parse back;
// pg_catalog gives the same facts as rows, and pg_get_constraintdef prints CHECKs in one canonical form.
// `PgQuery` is the part of pg's Client and PGlite that both have, so a live URL and an in-process test database take
// the same path.
import { foldChecks, note, parseDefault, toolTable } from "./common";
import type { NormColumn, NormFk, NormSchema, NormTable, NormType, ReportEntry } from "../types";

export type PgQuery = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

type Row = Record<string, unknown>;
const str = (v: unknown): string => String(v ?? "");
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : typeof v === "string" ? v.replace(/[{}]/g, "").split(/[ ,]+/).filter(Boolean).map(Number) : []);

const INT = new Set(["int2", "int4", "int8", "smallserial", "serial", "bigserial"]);
const FLOAT = new Set(["float4", "float8"]);
const TEXT = new Set(["text", "varchar", "bpchar", "citext", "name"]);

type Mapped = { type: NormType; notes: { level: ReportEntry["level"]; message: string }[]; maxLength?: number; scale?: number };

/** The mapping table for a Postgres column type. `fmt` is format_type(); `typname` is pg_type.typname; `typtype` 'e' is an enum. */
export function mapPgType(typname: string, fmt: string, typtype: string, enumLabels?: string[]): Mapped & { values?: string[] } {
  const notes: Mapped["notes"] = [];
  if (typtype === "e") return { type: "string", notes, values: enumLabels };
  if (typname.startsWith("_")) return { type: "other", notes };
  if (INT.has(typname)) return { type: "integer", notes };
  if (typname === "numeric") {
    const m = /\((\d+)(?:,\s*(\d+))?\)/.exec(fmt);
    const scale = m ? Number(m[2] ?? 0) : undefined;
    if (m && scale === 0) {
      notes.push({ level: "guess", message: `${fmt} has no fraction, so it is an integer field; a value past 2^53 would lose digits.` });
      return { type: "integer", notes, scale };
    }
    return { type: "number", notes, scale };
  }
  if (FLOAT.has(typname)) return { type: "number", notes };
  if (typname === "money") {
    notes.push({ level: "guess", message: "money is read as a number; the currency and rounding are the database's." });
    return { type: "number", notes };
  }
  if (typname === "bool") return { type: "boolean", notes };
  if (TEXT.has(typname)) {
    const m = /\((\d+)\)/.exec(fmt);
    if (typname === "bpchar" && m) notes.push({ level: "guess", message: `${fmt} pads with spaces; read as a string up to ${m[1]} characters.` });
    return { type: "string", notes, maxLength: m ? Number(m[1]) : undefined };
  }
  if (typname === "uuid") return { type: "uuid", notes };
  if (typname === "date") return { type: "date", notes };
  if (typname === "timestamp" || typname === "timestamptz") return { type: "datetime", notes };
  if (typname === "time" || typname === "timetz" || typname === "interval") {
    notes.push({ level: "guess", message: `${fmt} is read as a string; the spec has no time-of-day or interval type.` });
    return { type: "string", notes };
  }
  return { type: "other", notes };
}

/** Reads the schema (default `public`) into a NormSchema. Throws only when the database cannot be queried. */
export async function introspectPostgres(query: PgQuery, schema = "public", source = "postgres"): Promise<NormSchema> {
  const notes: ReportEntry[] = [];
  const rel = await query(
    `SELECT c.oid::bigint AS oid, c.relname, c.relkind::text AS relkind, c.relispartition
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('r','p','v','m','f') ORDER BY c.relname`,
    [schema],
  );
  const tables = new Map<number, NormTable>();
  for (const r of rel.rows) {
    const name = str(r.relname);
    const kind = str(r.relkind);
    const tool = toolTable(name);
    if (tool) notes.push(note(name, `Left out: ${tool}.`));
    else if (kind === "v" || kind === "m") notes.push({ level: "refused", where: name, message: `${kind === "v" ? "A view" : "A materialized view"}, not a table: no resource is made. Its base tables are adopted on their own.` });
    else if (kind === "f") notes.push({ level: "refused", where: name, message: "A foreign table: no resource is made." });
    else if (kind === "p") notes.push({ level: "refused", where: name, message: "A partitioned table: no resource is made." });
    else if (r.relispartition === true) notes.push(note(name, "A partition of another table; it is not a resource of its own."));
    else tables.set(Number(r.oid), { name, columns: [], primaryKey: [], foreignKeys: [], uniques: [], notes: [] });
  }
  if (tables.size === 0) return { source, tables: [], notes };

  const oids = [...tables.keys()].join(",");
  const enums = new Map<string, string[]>();
  for (const e of (await query(`SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid ORDER BY t.typname, e.enumsortorder`)).rows) {
    const k = str(e.typname);
    enums.set(k, [...(enums.get(k) ?? []), str(e.enumlabel)]);
  }

  const attnames = new Map<string, string>(); // `${oid}:${attnum}` -> name
  const cols = await query(
    `SELECT a.attrelid::bigint AS rel, a.attnum::int AS num, a.attname, t.typname, t.typtype::text AS typtype,
            format_type(CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE a.atttypid END, CASE WHEN t.typtype = 'd' THEN t.typtypmod ELSE a.atttypmod END) AS fmt,
            bt.typname AS basename, a.attnotnull, a.attgenerated::text AS generated, a.attidentity::text AS identity,
            pg_get_expr(d.adbin, d.adrelid) AS def
       FROM pg_attribute a
       JOIN pg_type t ON t.oid = a.atttypid
       LEFT JOIN pg_type bt ON bt.oid = t.typbasetype AND t.typtype = 'd'
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid IN (${oids}) AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attrelid, a.attnum`,
  );
  for (const r of cols.rows) {
    const table = tables.get(Number(r.rel))!;
    const name = str(r.attname);
    attnames.set(`${r.rel}:${r.num}`, name);
    const typtype = str(r.typtype);
    const typname = typtype === "d" ? str(r.basename) : str(r.typname);
    const fmt = str(r.fmt);
    const m = mapPgType(typname, fmt, typtype, enums.get(typname));
    const col: NormColumn = { name, type: m.type, dbType: typtype === "d" ? `${str(r.typname)} (${fmt})` : fmt, nullable: r.attnotnull !== true, notes: [...m.notes] };
    if (m.maxLength !== undefined) col.maxLength = m.maxLength;
    if (m.scale !== undefined) col.scale = m.scale;
    if (m.values) col.values = m.values;
    if (typtype === "d") col.notes!.push({ level: "guess", message: `Domain ${str(r.typname)} is read as its base type ${fmt}; the domain's own CHECKs are not read.` });
    if (r.generated === "s") col.generated = str(r.def);
    else if (r.def !== null && r.def !== undefined) {
      const def = str(r.def);
      if (/^nextval\(/i.test(def)) col.autoIncrement = true;
      else {
        const d = parseDefault(def, col.type);
        if (d.value !== undefined) col.default = d.value;
        else if (d.expr !== undefined) col.serverDefault = d.expr;
      }
    }
    if (r.identity === "a" || r.identity === "d") col.autoIncrement = true;
    table.columns.push(col);
  }

  const cons = await query(
    `SELECT c.conrelid::bigint AS rel, c.conname, c.contype::text AS contype, c.conkey, c.confkey, c.confrelid::bigint AS frel,
            c.confrelid::regclass::text AS fname, c.confdeltype::text AS del, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c WHERE c.conrelid IN (${oids}) ORDER BY c.conrelid, c.conname`,
  );
  const checks = new Map<number, { name: string; text: string }[]>();
    for (const r of cons.rows) {
    const rel = Number(r.rel);
    const table = tables.get(rel)!;
    const names = (v: unknown, relid: number): string[] => nums(v).map((n) => attnames.get(`${relid}:${n}`) ?? "?");
    const type = str(r.contype);
    if (type === "p") table.primaryKey = names(r.conkey, rel);
    else if (type === "u") table.uniques.push(names(r.conkey, rel));
    else if (type === "c") checks.set(rel, [...(checks.get(rel) ?? []), { name: str(r.conname), text: str(r.def) }]);
    else if (type === "x") table.notes.push({ level: "unmapped", where: table.name, message: `Exclusion constraint ${str(r.conname)} (${str(r.def)}) is not in the spec; the database keeps enforcing it.` });
    else if (type === "f") {
      const frel = Number(r.frel);
      const refTable = tables.get(frel)?.name ?? str(r.fname).replace(/^.*\./, "").replace(/"/g, "");
      const del = str(r.del);
      table.foreignKeys.push({
        columns: names(r.conkey, rel),
        refTable,
        refColumns: nums(r.confkey).map((n) => attnames.get(`${frel}:${n}`) ?? `#${n}`),
        onDelete: del === "c" ? "cascade" : del === "r" || del === "a" ? "restrict" : "other",
        onDeleteRaw: { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" }[del] ?? del,
      } satisfies NormFk);
    }
  }
  for (const [rel, table] of tables) foldChecks(table, checks.get(rel) ?? []);
  // `attnames` only holds the adopted tables; a foreign key into another schema keeps the name regclass gave it.
  const idx = await query(
    `SELECT i.indrelid::bigint AS rel, ic.relname AS name, i.indisunique, i.indisprimary,
            string_to_array(i.indkey::text, ' ') AS keys, pg_get_expr(i.indpred, i.indrelid) AS pred,
            pg_get_expr(i.indexprs, i.indrelid) AS expr,
            EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid) AS by_constraint
       FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid
      WHERE i.indrelid IN (${oids}) ORDER BY i.indrelid, ic.relname`,
  );
  for (const r of idx.rows) {
    if (r.indisprimary === true || r.by_constraint === true) continue;
    const table = tables.get(Number(r.rel))!;
    const cols = nums(r.keys).map((n) => attnames.get(`${r.rel}:${n}`) ?? "?");
    if (r.indisunique === true) {
      if (r.pred || r.expr) table.notes.push({ level: "unmapped", where: table.name, message: `Unique index ${str(r.name)} is ${r.pred ? `partial (WHERE ${str(r.pred)})` : `on an expression (${str(r.expr)})`}; the spec's unique is for a whole column.` });
      else table.uniques.push(cols);
    } else table.notes.push(note(table.name, `Index ${str(r.name)} (${cols.join(", ")}) is not in the spec; it stays in the database.`));
  }

  const trg = await query(`SELECT tgrelid::bigint AS rel, tgname FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (${oids}) ORDER BY tgname`);
  for (const r of trg.rows) tables.get(Number(r.rel))!.notes.push({ level: "unmapped", where: tables.get(Number(r.rel))!.name, message: `Trigger ${str(r.tgname)} is not adopted; it keeps running in the database.` });

  return { source, tables: [...tables.values()], notes };
}

/** Opens a live URL with pg, introspects it, and closes. */
export async function introspectPostgresUrl(url: string, schema = "public"): Promise<NormSchema> {
  const { Client } = await import("pg");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await introspectPostgres((sql, params) => client.query(sql, params), schema, redact(url));
  } finally {
    await client.end();
  }
}

/**
 * Opens a PGlite data folder (what a generated app keeps in PGLITE_DATA_DIR), introspects it, and closes. PGlite is loaded
 * when asked for, so the rest of adopt needs nothing but pg.
 */
export async function introspectPgliteDir(dir: string, schema = "public"): Promise<NormSchema> {
  let PGlite: new (dir: string) => { query: PgQuery; close: () => Promise<void> };
  try {
    // Loaded with require so the package's type declarations (which need @types/emscripten) stay out of the build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ({ PGlite } = require("@electric-sql/pglite") as { PGlite: typeof PGlite });
  } catch {
    throw new Error(`"${dir}" is a folder, which adopt reads as a PGlite database; @electric-sql/pglite is not installed here (npm i @electric-sql/pglite).`);
  }
  const db = new PGlite(dir);
  try {
    return await introspectPostgres((sql, params) => db.query(sql, params), schema, `pglite:${dir}`);
  } finally {
    await db.close();
  }
}

/** The URL without its password, for the report. */
export function redact(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return "postgres";
  }
}
