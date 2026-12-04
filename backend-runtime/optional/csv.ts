// CSV in and out: the text of an export, and the rows of an import. Copied as is into a generated app (src/server/csv.ts)
// only when a resource declares `csv`. RFC 4180 as spreadsheets write it: commas, double quotes (a quote inside is
// doubled), values with line breaks, CRLF or LF, an optional byte order mark.
//
// Imports are all or nothing: parseCsv and csvRows check the whole file (the header, then each cell's type) and the
// router then creates the rows in one transaction, so a bad line leaves nothing behind. Lines are counted as an editor
// shows them, the header being line 1; a value with a line break counts the lines it spans.
import { and, eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Request } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";

/** One record of the file, and the line it starts on. */
export type CsvRecord = { line: number; cells: string[] };

/** The text of a CSV request body, at most `limit` bytes; a body of another type, or a larger one, is a 400 or 413. */
export async function readCsv(req: Request, limit: number): Promise<string> {
  const type = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "text/csv") throw new HttpError(400, "Send the file as text/csv");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) {
      // Read on, so the client can be answered; keep nothing.
      continue;
    }
    chunks.push(chunk);
  }
  if (size > limit) throw new HttpError(413, `The CSV file can be at most ${Math.round(limit / 1048576)} MB`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new HttpError(400, "The CSV file is not UTF-8 text");
  }
  return text.startsWith("﻿") ? text.slice(1) : text;
}

/** The records of a CSV text, blank lines skipped. A quote that is never closed, or a quote inside an unquoted value, is a 400 naming the line. */
export function parseCsv(text: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let start = 1;
  const endCell = (): void => {
    cells.push(cell);
    cell = "";
    wasQuoted = false;
  };
  const endRecord = (): void => {
    endCell();
    if (!(cells.length === 1 && cells[0] === "")) records.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (c === "\n") line++;
        cell += c;
      }
      continue;
    }
    if (c === '"') {
      if (cell !== "" || wasQuoted) throw new HttpError(400, `Line ${line}: a quote in the middle of a value; put the whole value in quotes and double the quotes inside it`);
      quoted = true;
      wasQuoted = true;
    } else if (c === ",") {
      endCell();
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      start = line;
    } else {
      if (wasQuoted) throw new HttpError(400, `Line ${line}: text after a closing quote`);
      cell += c;
    }
  }
  if (quoted) throw new HttpError(400, `Line ${start}: a quoted value is never closed`);
  if (cell !== "" || cells.length > 0 || wasQuoted) endRecord();
  return records;
}

/** A column of an import: the field it fills, its type, and the other names its header may carry. */
export type CsvColumn = { name: string; type: "string" | "number" | "integer" | "boolean"; required: boolean; aliases?: readonly string[] };

/** A line of an import: the body to create, with the cells of the ref columns still as written (the router resolves them). */
export type CsvRow = { line: number; body: Record<string, unknown> };

/** A text a spreadsheet would run as a formula starts with one of these: an export puts a quote in front, an import takes it off. */
const FORMULA = /^[=+\-@\t\r]/;

/** An export's text cell, safe to open in a spreadsheet. */
export const safeText = (value: string): string => (FORMULA.test(value) ? `'${value}` : value);
const unsafeText = (cell: string): string => (cell.startsWith("'") && FORMULA.test(cell.slice(1)) ? cell.slice(1) : cell);

const BOOLEANS: Record<string, boolean> = { true: true, false: false, yes: true, no: false, "1": true, "0": false };

/**
 * The bodies of an import. The header (line 1) must name every required column once and no unknown one; `ignored`
 * lists the columns an export holds that an import does not read (id, createdAt, server-set fields). A cell is read as its
 * column's type; an empty cell leaves the field out (so it is the field's own default, or its "required" message).
 */
export function csvRows(records: CsvRecord[], columns: readonly CsvColumn[], ignored: readonly string[]): CsvRow[] {
  const header = records[0];
  if (!header) throw new HttpError(400, "Line 1: the file is empty; the first line names the columns");
  const target = new Map<string, CsvColumn>();
  for (const col of columns) for (const name of [col.name, ...(col.aliases ?? [])]) target.set(name, col);
  const used = new Set<CsvColumn>();
  const at: (CsvColumn | null)[] = header.cells.map((raw) => {
    const name = raw.trim();
    if (ignored.includes(name)) return null;
    const col = target.get(name);
    if (!col) throw new HttpError(400, `Line 1: there is no column called ${JSON.stringify(name)}; the columns are ${columns.map((c) => c.name).join(", ")}`);
    if (used.has(col)) throw new HttpError(400, `Line 1: the column ${col.name} is listed twice`);
    used.add(col);
    return col;
  });
  for (const col of columns) if (col.required && !used.has(col)) throw new HttpError(400, `Line 1: the file has no ${col.name} column`);
  return records.slice(1).map(({ line, cells }) => {
    if (cells.length !== header.cells.length) throw new HttpError(400, `Line ${line}: ${cells.length} values, but the header has ${header.cells.length} columns`);
    const body: Record<string, unknown> = {};
    cells.forEach((raw, i) => {
      const col = at[i];
      if (!col) return;
      const cell = col.type === "string" ? unsafeText(raw) : raw.trim();
      if (cell === "") return;
      switch (col.type) {
        case "string":
          body[col.name] = cell;
          break;
        case "boolean": {
          const b = BOOLEANS[cell.toLowerCase()];
          if (b === undefined) throw new HttpError(400, `Line ${line}, ${col.name}: ${JSON.stringify(cell)} is not yes or no (true, false, yes, no, 1 or 0)`, col.name);
          body[col.name] = b;
          break;
        }
        default: {
          const n = Number(cell);
          if (!Number.isFinite(n) || !/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(cell)) throw new HttpError(400, `Line ${line}, ${col.name}: ${JSON.stringify(cell)} is not a number`, col.name);
          body[col.name] = n;
        }
      }
    });
    return { line, body };
  });
}

/** One export cell: null as empty, a text made safe for a spreadsheet, a number or yes/no as itself. */
export function csvCell(value: unknown, type: CsvColumn["type"] | "date"): string {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return type === "string" ? safeText(text) : text;
}

/** The CSV text of `rows` (arrays of cells), CRLF between lines as RFC 4180 says, a value quoted when it needs to be. */
export function formatCsv(rows: readonly (readonly string[])[]): string {
  const quote = (s: string): string => (/[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return `${rows.map((r) => r.map(quote).join(",")).join("\r\n")}\r\n`;
}

/** An error from creating the row on `line` of an import, as the 400 that names the line (and the field when it knows it); anything else is not the file's fault and passes through. */
export function atLine(line: number, e: unknown, describe: (e: unknown) => { message: string; field?: string } | undefined): unknown {
  if (e instanceof HttpError && /^Line \d+/.test(e.message)) return e;
  const said = describe(e);
  if (!said) return e;
  return new HttpError(400, `Line ${line}${said.field ? `, ${said.field}` : ""}: ${said.message}`, said.field);
}

/** The parent a ref column of an import points at: its table and id column, the column its single title field is (null when the title is not one field), and what it is called in a message. */
export type RefParent = {
  table: PgTable;
  id: AnyPgColumn;
  title: AnyPgColumn | null;
  what: string;
  /** With workspaces: only rows of the open workspace count (a row of another is "no such row"). */
  scope?: SQL;
};

/** The id of the parent row a ref cell names: the cell is an id, or the parent's title (when one field names it and exactly one row has it); else a 400 naming the field. */
export async function resolveRef(q: Pick<Db, "select">, parent: RefParent, cell: string, field: string): Promise<string> {
  const byId = await q.select({ id: parent.id }).from(parent.table).where(and(eq(parent.id, cell), parent.scope)).limit(1);
  if (byId.length > 0) return cell;
  if (parent.title !== null) {
    const byTitle = await q.select({ id: parent.id }).from(parent.table).where(and(eq(parent.title, cell), parent.scope)).limit(2);
    if (byTitle.length === 1) return String(byTitle[0]!.id);
    if (byTitle.length > 1) throw new HttpError(400, `More than one ${parent.what} is called ${JSON.stringify(cell)}; use its id`, field);
    throw new HttpError(400, `There is no ${parent.what} called ${JSON.stringify(cell)}`, field);
  }
  throw new HttpError(400, `There is no ${parent.what} with that id`, field);
}
