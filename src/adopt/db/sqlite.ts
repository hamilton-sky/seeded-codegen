// SQLite introspection with node:sqlite: PRAGMA table_xinfo, foreign_key_list, index_list and index_info; CHECK clauses
// are read from the CREATE TABLE text in sqlite_master, which is the only place SQLite keeps them.
import { DatabaseSync } from "node:sqlite";
import { foldChecks, note, parseDefault, toolTable } from "./common";
import type { NormColumn, NormSchema, NormTable, NormType, ReportEntry } from "../types";

type Row = Record<string, unknown>;
const str = (v: unknown): string => String(v ?? "");
const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** The mapping table for a SQLite declared type (SQLite itself only has affinities, so the declared name is read). */
export function mapSqliteType(declared: string): { type: NormType; maxLength?: number; scale?: number; notes: NormColumn["notes"] } {
  const d = declared.trim().toLowerCase();
  const notes: NonNullable<NormColumn["notes"]> = [];
  const len = /\(\s*(\d+)\s*(?:,\s*(\d+))?\s*\)/.exec(d);
  if (/^(bool|boolean)$/.test(d)) return { type: "boolean", notes };
  if (/^uuid$/.test(d)) return { type: "uuid", notes };
  if (/^date$/.test(d)) return { type: "date", notes };
  if (/^(datetime|timestamp)/.test(d)) return { type: "datetime", notes };
  if (/^(time|interval)/.test(d)) {
    notes.push({ level: "guess", message: `${declared} is read as a string; the spec has no time-of-day or interval type.` });
    return { type: "string", notes };
  }
  if (/json/.test(d)) return { type: "other", notes };
  if (/int/.test(d)) return { type: "integer", notes };
  if (/char|clob|text/.test(d)) return { type: "string", maxLength: len ? Number(len[1]) : undefined, notes };
  if (/real|floa|doub/.test(d)) return { type: "number", notes };
  if (/numeric|decimal/.test(d)) {
    const scale = len?.[2] !== undefined ? Number(len[2]) : undefined;
    if (len && scale === 0) {
      notes.push({ level: "guess", message: `${declared} has no fraction, so it is an integer field.` });
      return { type: "integer", notes, scale };
    }
    return { type: "number", scale, notes };
  }
  return { type: "other", notes }; // BLOB, or no declared type at all
}

/** The CHECK(...) clauses of a CREATE TABLE statement. */
export function checkClauses(sql: string): { name?: string; text: string }[] {
  const out: { name?: string; text: string }[] = [];
  let i = 0;
  const re = /\bCHECK\s*\(/gi;
  for (;;) {
    re.lastIndex = i;
    const m = re.exec(sql);
    if (!m) break;
    // Skip a match inside a string literal or a quoted identifier.
    const before = sql.slice(0, m.index);
    if (((before.match(/'/g) ?? []).length % 2) === 1 || ((before.match(/"/g) ?? []).length % 2) === 1) {
      i = m.index + 5;
      continue;
    }
    const start = m.index + m[0].length;
    let depth = 1;
    let quote = "";
    let j = start;
    for (; j < sql.length && depth > 0; j++) {
      const c = sql[j]!;
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === "'" || c === '"' || c === "`") quote = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    const cn = /CONSTRAINT\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|\w+)\s*$/i.exec(before);
    out.push({ name: cn ? cn[1]!.replace(/^["`\[]|["`\]]$/g, "") : undefined, text: sql.slice(start, j - 1) });
    i = j;
  }
  return out;
}

export function introspectSqliteDb(db: DatabaseSync, source = "sqlite"): NormSchema {
  const all = (sql: string): Row[] => db.prepare(sql).all() as Row[];
  const notes: ReportEntry[] = [];
  const tables: NormTable[] = [];
  for (const m of all(`SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`)) {
    const name = str(m.name);
    const tool = toolTable(name);
    if (tool) {
      notes.push(note(name, `Left out: ${tool}.`));
      continue;
    }
    if (m.type === "view") {
      notes.push({ level: "refused", where: name, message: "A view, not a table: no resource is made. Its base tables are adopted on their own." });
      continue;
    }
    const sql = str(m.sql);
    if (/CREATE\s+VIRTUAL\s+TABLE/i.test(sql)) {
      notes.push({ level: "refused", where: name, message: "A virtual table: no resource is made." });
      continue;
    }
    const table: NormTable = { name, columns: [], primaryKey: [], foreignKeys: [], uniques: [], notes: [] };
    const pk: { seq: number; name: string }[] = [];
    for (const c of all(`PRAGMA table_xinfo(${q(name)})`)) {
      if (Number(c.hidden) === 1) continue; // a virtual-table column
      const declared = str(c.type);
      const m2 = mapSqliteType(declared);
      const col: NormColumn = { name: str(c.name), type: m2.type, dbType: declared || "(no declared type)", nullable: Number(c.notnull) === 0 && Number(c.pk) === 0, notes: [...(m2.notes ?? [])] };
      if (m2.maxLength !== undefined) col.maxLength = m2.maxLength;
      if (m2.scale !== undefined) col.scale = m2.scale;
      if (Number(c.hidden) >= 2) col.generated = "(expression not read from SQLite)";
      else if (c.dflt_value !== null && c.dflt_value !== undefined) {
        const d = parseDefault(str(c.dflt_value), col.type);
        if (d.value !== undefined) col.default = d.value;
        else if (d.expr !== undefined) col.serverDefault = d.expr;
      }
      if (Number(c.pk) > 0) pk.push({ seq: Number(c.pk), name: col.name });
      table.columns.push(col);
    }
    table.primaryKey = pk.sort((a, b) => a.seq - b.seq).map((p) => p.name);
    if (/\bAUTOINCREMENT\b/i.test(sql) || (table.primaryKey.length === 1 && table.columns.find((c) => c.name === table.primaryKey[0])?.dbType.toLowerCase() === "integer")) {
      const c = table.columns.find((x) => x.name === table.primaryKey[0]);
      if (c && c.type === "integer") c.autoIncrement = true;
    }

    const fks = new Map<number, { table: string; from: string[]; to: (string | null)[]; del: string }>();
    for (const f of all(`PRAGMA foreign_key_list(${q(name)})`)) {
      const id = Number(f.id);
      const cur = fks.get(id) ?? { table: str(f.table), from: [], to: [], del: str(f.on_delete) };
      cur.from.push(str(f.from));
      cur.to.push(f.to === null ? null : str(f.to));
      fks.set(id, cur);
    }
    for (const f of fks.values()) {
      const del = f.del.toUpperCase();
      table.foreignKeys.push({
        columns: f.from,
        refTable: f.table,
        refColumns: f.to.map((t) => t ?? "(primary key)"),
        onDelete: del === "CASCADE" ? "cascade" : del === "RESTRICT" || del === "NO ACTION" || del === "" ? "restrict" : "other",
        onDeleteRaw: del || "NO ACTION",
      });
    }

    for (const ix of all(`PRAGMA index_list(${q(name)})`)) {
      const iname = str(ix.name);
      if (str(ix.origin) === "pk") continue;
      const cols = all(`PRAGMA index_info(${q(iname)})`).map((c) => (c.name === null ? null : str(c.name)));
      if (Number(ix.unique) === 1) {
        if (Number(ix.partial) === 1 || cols.includes(null)) table.notes.push({ level: "unmapped", where: name, message: `Unique index ${iname} is ${Number(ix.partial) === 1 ? "partial" : "on an expression"}; the spec's unique is for a whole column.` });
        else table.uniques.push(cols as string[]);
      } else if (str(ix.origin) === "c") table.notes.push(note(name, `Index ${iname} (${cols.join(", ")}) is not in the spec; it stays in the database.`));
    }
    foldChecks(table, checkClauses(sql));
    for (const t of all(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ${"'" + name.replace(/'/g, "''") + "'"}`))
      table.notes.push({ level: "unmapped", where: name, message: `Trigger ${str(t.name)} is not adopted; it keeps running in the database.` });
    tables.push(table);
  }
  return { source, tables, notes };
}

export function introspectSqliteFile(path: string): NormSchema {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return introspectSqliteDb(db, `sqlite:${path}`);
  } finally {
    db.close();
  }
}
