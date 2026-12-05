// Belt and braces behind the planner: read the SQL drizzle-kit wrote and refuse a statement that loses or may break
// data unless the plan allowed it. The planner works on the spec, this works on what will really run, so a planner bug
// (or a hand-edited migration) cannot slip a DROP COLUMN through.
//
// Scanned: DROP TABLE, ALTER TABLE ... DROP COLUMN, ALTER COLUMN ... SET DATA TYPE / TYPE, ALTER COLUMN ... SET NOT NULL
// and ALTER TABLE ... ADD CONSTRAINT ... UNIQUE. A RENAME is never a finding; CREATE TABLE and ADD COLUMN are not either
// (a new table is empty; a new required column without a default is the planner's `needs-default` case).
import type { AllowedStatements } from "./types";

export type ScanKind = "drop-table" | "drop-column" | "alter-type" | "set-not-null" | "add-unique";

export type ScanFinding = { kind: ScanKind; table: string; column?: string; statement: string; message: string };

export const NOTHING_ALLOWED: AllowedStatements = { dropTables: [], dropColumns: [], alterTypes: [], setNotNull: [], addUnique: [] };

/** drizzle-kit separates statements with this marker; custom files may use plain semicolons. */
const BREAKPOINT = /-->\s*statement-breakpoint/g;

/** Strips `--` comments (but not the breakpoint marker, which is split first) and splits on `;` outside quotes. */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  for (const chunk of sql.split(BREAKPOINT)) {
    let cur = "";
    let quote: string | null = null;
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]!;
      if (quote) {
        cur += ch;
        if (ch === quote) quote = null;
      } else if (ch === "'" || ch === '"') {
        quote = ch;
        cur += ch;
      } else if (ch === "-" && chunk[i + 1] === "-") {
        while (i < chunk.length && chunk[i] !== "\n") i++;
      } else if (ch === ";") {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
  }
  return out.map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s !== "");
}

const IDENT = String.raw`(?:"((?:[^"]|"")+)"|([A-Za-z_][\w$]*))`;
/** [schema.]table, schema optional; returns the table. */
const TABLE = String.raw`(?:${IDENT}\.)?${IDENT}`;
const pick = (m: RegExpMatchArray, i: number): string => (m[i] ?? m[i + 1] ?? "").replace(/""/g, '"');

const RE_DROP_TABLE = new RegExp(String.raw`^DROP TABLE (?:IF EXISTS )?${TABLE}`, "i");
const RE_ALTER = new RegExp(String.raw`^ALTER TABLE (?:ONLY )?(?:IF EXISTS )?${TABLE} (.*)$`, "i");
const RE_DROP_COLUMN = new RegExp(String.raw`^DROP COLUMN (?:IF EXISTS )?${IDENT}`, "i");
const RE_ALTER_TYPE = new RegExp(String.raw`^ALTER COLUMN ${IDENT} (?:SET DATA TYPE|TYPE) `, "i");
const RE_NOT_NULL = new RegExp(String.raw`^ALTER COLUMN ${IDENT} SET NOT NULL`, "i");
const RE_UNIQUE = /^ADD CONSTRAINT (?:"(?:[^"]|"")+"|\S+) UNIQUE\s*(?:NULLS NOT DISTINCT\s*)?\(([^)]*)\)/i;

const allowedIn = (list: readonly string[], key: string): boolean => list.includes(key);

/** The findings in one SQL text; `allowed` is what the plan let through (default: nothing). */
export function scanSql(sql: string, allowed: AllowedStatements = NOTHING_ALLOWED): ScanFinding[] {
  const findings: ScanFinding[] = [];
  for (const statement of splitStatements(sql)) {
    const drop = statement.match(RE_DROP_TABLE);
    if (drop) {
      const table = pick(drop, 3) || pick(drop, 3);
      if (!allowedIn(allowed.dropTables, table))
        findings.push({ kind: "drop-table", table, statement, message: `drops table ${table}, which the migration plan did not allow` });
      continue;
    }
    const alter = statement.match(RE_ALTER);
    if (!alter) continue;
    const table = pick(alter, 3);
    // drizzle-kit writes one action per statement; a comma list would be several, so scan each part after the first.
    const rest = alter[5] ?? "";
    for (const action of splitActions(rest)) {
      const col = action.match(RE_DROP_COLUMN);
      if (col) {
        const column = pick(col, 1);
        if (!allowedIn(allowed.dropColumns, `${table}.${column}`))
          findings.push({ kind: "drop-column", table, column, statement, message: `drops column ${table}.${column}, which the migration plan did not allow` });
        continue;
      }
      const type = action.match(RE_ALTER_TYPE);
      if (type) {
        const column = pick(type, 1);
        if (!allowedIn(allowed.alterTypes, `${table}.${column}`))
          findings.push({ kind: "alter-type", table, column, statement, message: `changes the type of ${table}.${column}, which the migration plan did not allow` });
        continue;
      }
      const nn = action.match(RE_NOT_NULL);
      if (nn) {
        const column = pick(nn, 1);
        if (!allowedIn(allowed.setNotNull, `${table}.${column}`))
          findings.push({ kind: "set-not-null", table, column, statement, message: `makes ${table}.${column} NOT NULL, which the migration plan did not allow` });
        continue;
      }
      const uq = action.match(RE_UNIQUE);
      if (uq) {
        const columns = (uq[1] ?? "").split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
        const known = columns.length === 1 && allowedIn(allowed.addUnique, `${table}.${columns[0]}`);
        if (!known)
          findings.push({ kind: "add-unique", table, column: columns.join(", "), statement, message: `adds a unique constraint on ${table} (${columns.join(", ")}), which the migration plan did not allow` });
      }
    }
  }
  return findings;
}

/** Splits `a, b` actions of one ALTER TABLE on top-level commas. */
function splitActions(rest: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = "";
  for (const ch of rest) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter((s) => s !== "");
}

/** One "- " line per finding, naming the file: what a refusal prints. */
export function describeFindings(file: string, findings: readonly ScanFinding[]): string[] {
  return findings.map((f) => `- ${file} ${f.message}. Change the spec so the plan allows it (see "migrations" in the book), or pass --allow-destructive when losing it is the point.`);
}
