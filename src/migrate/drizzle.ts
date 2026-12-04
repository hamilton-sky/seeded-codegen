// Everything that touches drizzle-kit and the drizzle/ folder. The spike (docs/migrations-spike.md) settled how:
//
//  * drizzle-kit 0.31.11 cannot be asked a question without a terminal. With stdin closed, a rename (or any column or table
//    that is both dropped and added) stops with "Interactive prompts require a TTY" and exit code 0, writing nothing.
//    So the planner declares renames and this module answers them itself.
//  * `generate --custom --name x` writes an empty .sql, a journal entry and a snapshot that is a COPY of the previous one.
//    It does not describe the schema we are moving to, so the next `generate` would still see the rename. The fix is to
//    patch that copied snapshot (renameInSnapshot) so it equals the schema after the rename.
//
// Order of one migration run: renames (custom file + patched snapshot) -> drizzle-kit generate (adds, drops, changes) ->
// SQL scan of what it wrote -> backfills (custom file; the new column exists by then).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describeFindings, scanSql } from "./sql-scan";
import type { Backfill, HistoryHashes, MigrationPlan, RenameColumn, RenameTable } from "./types";

export const CODEGEN_DIR = ".codegen";
export const APPLIED_SPEC = `${CODEGEN_DIR}/applied-spec.json`;
export const HISTORY_FILE = `${CODEGEN_DIR}/migration-history.json`;
export const DRIZZLE_DIR = "drizzle";

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

// ---------------------------------------------------------------------------------------------------------------------
// applied spec and history

export function readAppliedSpec(appDir: string): unknown | null {
  const file = join(appDir, APPLIED_SPEC);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${APPLIED_SPEC} cannot be read (${(e as Error).message}); fix or remove it`);
  }
}

function atomicWrite(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}

export function writeAppliedSpec(appDir: string, spec: unknown): void {
  atomicWrite(join(appDir, APPLIED_SPEC), `${JSON.stringify(spec, null, 2)}\n`);
}

/** Every file of drizzle/ that is history: the .sql files and meta/*.json, as path -> sha256. */
export function historyHashes(appDir: string): HistoryHashes {
  const out: HistoryHashes = {};
  const walk = (rel: string): void => {
    const dir = join(appDir, rel);
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(appDir, path)).isDirectory()) walk(path);
      else if (name.endsWith(".sql") || name.endsWith(".json")) out[path] = sha256(readFileSync(join(appDir, path)));
    }
  };
  walk(DRIZZLE_DIR);
  return out;
}

export function writeHistory(appDir: string): HistoryHashes {
  const hashes = historyHashes(appDir);
  atomicWrite(join(appDir, HISTORY_FILE), `${JSON.stringify({ generator: "seeded-codegen", history: hashes }, null, 2)}\n`);
  return hashes;
}

export function readHistory(appDir: string): HistoryHashes | null {
  const file = join(appDir, HISTORY_FILE);
  if (!existsSync(file)) return null;
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { history?: HistoryHashes };
    return j.history ?? null;
  } catch {
    return null;
  }
}

/**
 * One "- " line per recorded migration file that is gone or different. A new file is not a problem (history only
 * grows); `drizzle/meta/_journal.json` is allowed to change, since each migration appends to it: it must only keep every
 * line it had, which is checked by the sql and snapshot files it points at, so it is skipped here.
 */
export function historyProblems(appDir: string, recorded: HistoryHashes): string[] {
  const now = historyHashes(appDir);
  const problems: string[] = [];
  for (const [path, want] of Object.entries(recorded)) {
    if (path.endsWith("_journal.json")) continue;
    const have = now[path];
    if (have === undefined)
      problems.push(`- ${path} is part of the migration history and is missing. Restore it (git checkout); deleting a migration breaks every database that already applied it.`);
    else if (have !== want)
      problems.push(`- ${path} is part of the migration history and was edited. Migrations are append-only: restore it and add a new change to the spec instead.`);
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------------
// running drizzle-kit

export type KitResult = { status: number | null; output: string; prompted: boolean };

export const PROMPT_MARKER = "Interactive prompts require a TTY";

/** drizzle-kit in the app folder with stdin closed (a prompt fails at once) and no colour. */
export function runKit(appDir: string, args: string[]): KitResult {
  const bin = join(appDir, "node_modules", ".bin", "drizzle-kit");
  if (!existsSync(bin)) {
    const r = spawnSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: appDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    if (r.status !== 0 || !existsSync(bin)) return { status: r.status ?? 1, output: `${r.stdout}${r.stderr}\nnpm install did not provide drizzle-kit`, prompted: false };
  }
  const r = spawnSync(bin, args, { cwd: appDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" } });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return { status: r.status, output, prompted: output.includes(PROMPT_MARKER) };
}

const sqlFiles = (appDir: string): string[] => (existsSync(join(appDir, DRIZZLE_DIR)) ? readdirSync(join(appDir, DRIZZLE_DIR)).filter((f) => f.endsWith(".sql")).sort() : []);

// ---------------------------------------------------------------------------------------------------------------------
// the snapshot patch

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const swapQuoted = (text: string, from: string, to: string): string => text.split(`"${from}"`).join(`"${to}"`);

/**
 * `snapshot` as drizzle-kit would have written it for the schema after the renames. Mutates and returns it. Also returns
 * the `ALTER ... RENAME CONSTRAINT` statements that keep the database's names equal to the snapshot's (Postgres does not
 * rename a unique, foreign key or check constraint along with its column or table, and drizzle-kit would otherwise see
 * the changed name as a drop and an add).
 */
export function renameInSnapshot(snapshot: Json, tables: readonly RenameTable[], columns: readonly RenameColumn[]): { snapshot: Json; constraintSql: string[] } {
  const constraintSql: string[] = [];
  const tableTo = new Map(tables.map((t) => [t.from, t.to]));
  const colsOf = new Map<string, Map<string, string>>(); // by NEW table name -> old column -> new column
  for (const c of columns) {
    const m = colsOf.get(c.table) ?? new Map<string, string>();
    m.set(c.from, c.to);
    colsOf.set(c.table, m);
  }
  const newTableOf = (name: string): string => tableTo.get(name) ?? name;
  const colRenames = (newTable: string): Map<string, string> => colsOf.get(newTable) ?? new Map();
  const renamedCol = (newTable: string, col: string): string => colRenames(newTable).get(col) ?? col;

  const out: Json = {};
  for (const [key, table] of Object.entries(snapshot.tables as Json)) {
    const oldTable: string = table.name;
    const newTable = newTableOf(oldTable);
    const cr = colRenames(newTable);
    const schema: string = table.schema ?? "";
    const q = (n: string): string => (schema ? `"${schema}"."${n}"` : `"${n}"`);
    const fixExpr = (text: string): string => {
      let s = text;
      if (newTable !== oldTable) s = swapQuoted(s, oldTable, newTable);
      for (const [from, to] of cr) s = swapQuoted(s, from, to);
      return s;
    };
    const t: Json = { ...table, name: newTable };
    t.columns = {};
    for (const [ck, col] of Object.entries(table.columns as Json)) {
      const to = cr.get(ck) ?? ck;
      const c: Json = { ...col, name: to };
      if (c.generated?.as) c.generated = { ...c.generated, as: fixExpr(c.generated.as) };
      t.columns[to] = c;
    }
    const renameName = (old: string, build: (() => string) | null, kind: "constraint" | "index"): string => {
      let name = old;
      if (build) name = build();
      if (name !== old) constraintSql.push(kind === "index" ? `ALTER INDEX ${q(old)} RENAME TO ${q(name).split(".").pop()};` : `ALTER TABLE ${q(newTable)} RENAME CONSTRAINT "${old}" TO "${name}";`);
      return name;
    };
    const retemplate = (old: string, oldParts: string[], newParts: string[], suffix: string): string => (old === `${oldParts.join("_")}${suffix}` ? `${newParts.join("_")}${suffix}` : old);

    t.uniqueConstraints = {};
    for (const [uk, u] of Object.entries((table.uniqueConstraints ?? {}) as Json)) {
      const cols: string[] = (u.columns as string[]).map((c) => cr.get(c) ?? c);
      const name = renameName(uk, () => retemplate(uk, [oldTable, ...(u.columns as string[])], [newTable, ...cols], "_unique"), "constraint");
      t.uniqueConstraints[name] = { ...u, name, columns: cols };
    }
    t.foreignKeys = {};
    for (const [fk, f] of Object.entries((table.foreignKeys ?? {}) as Json)) {
      const from: string[] = (f.columnsFrom as string[]).map((c) => cr.get(c) ?? c);
      const toTable = newTableOf(f.tableTo);
      const toCols: string[] = (f.columnsTo as string[]).map((c) => renamedCol(toTable, c));
      const name = renameName(fk, () => retemplate(fk, [f.tableFrom, ...(f.columnsFrom as string[]), f.tableTo, ...(f.columnsTo as string[])], [newTable, ...from, toTable, ...toCols], "_fk"), "constraint");
      t.foreignKeys[name] = { ...f, name, tableFrom: newTable, columnsFrom: from, tableTo: toTable, columnsTo: toCols };
    }
    t.checkConstraints = {};
    for (const [ck, c] of Object.entries((table.checkConstraints ?? {}) as Json)) {
      const name = renameName(
        ck,
        () => {
          let n = newTable !== oldTable && ck.startsWith(`${oldTable}_`) ? `${newTable}_${ck.slice(oldTable.length + 1)}` : ck;
          for (const [from, to] of cr) if (n.startsWith(`${newTable}_${from}_`)) n = `${newTable}_${to}_${n.slice(newTable.length + from.length + 2)}`;
          return n;
        },
        "constraint",
      );
      t.checkConstraints[name] = { ...c, name, value: fixExpr(c.value) };
    }
    t.indexes = {};
    for (const [ik, ix] of Object.entries((table.indexes ?? {}) as Json)) {
      const name = renameName(ik, () => (newTable !== oldTable && ik.startsWith(`${oldTable}_`) ? `${newTable}_${ik.slice(oldTable.length + 1)}` : ik), "index");
      t.indexes[name] = { ...ix, name, columns: (ix.columns as Json[]).map((c) => ({ ...c, expression: c.isExpression ? fixExpr(c.expression) : (cr.get(c.expression) ?? c.expression) })) };
    }
    out[`${schema ? `${schema}.` : "public."}${newTable}`] = t;
  }
  snapshot.tables = out;
  return { snapshot, constraintSql };
}

// ---------------------------------------------------------------------------------------------------------------------
// custom migrations

const BREAK = "\n--> statement-breakpoint\n";

/** `RENAME TABLE`s first, then `RENAME COLUMN`s (by the table's new name), then the constraint renames. */
export function renameSql(tables: readonly RenameTable[], columns: readonly RenameColumn[], constraintSql: readonly string[] = []): string {
  return `${[
    ...tables.map((t) => `ALTER TABLE "${t.from}" RENAME TO "${t.to}";`),
    ...columns.map((c) => `ALTER TABLE "${c.table}" RENAME COLUMN "${c.from}" TO "${c.to}";`),
    ...constraintSql,
  ].join(BREAK)}\n`;
}

export function backfillSql(backfills: readonly Backfill[]): string {
  return `${backfills.map((b) => `UPDATE "${b.table}" SET "${b.column}" = CAST("${b.from}" AS ${b.sqlType}) WHERE "${b.from}" IS NOT NULL;`).join(BREAK)}\n`;
}

/** `drizzle-kit generate --custom --name <name>`: returns the new .sql file's name (inside drizzle/). */
function newCustomFile(appDir: string, name: string): { file: string } | { error: string } {
  const before = new Set(sqlFiles(appDir));
  const r = runKit(appDir, ["generate", "--custom", "--name", name]);
  const created = sqlFiles(appDir).filter((f) => !before.has(f));
  if (created.length !== 1) return { error: `drizzle-kit generate --custom did not write exactly one file (${created.length}): ${r.output.trim().split("\n").slice(-3).join(" | ")}` };
  return { file: created[0]! };
}

export type MigrationResult = { ok: true; files: string[]; lines: string[] } | { ok: false; exit: number; lines: string[] };

/**
 * Write the migrations for `plan` into the app's drizzle/ folder (the new schema is already on disk): see the header for
 * the order. Returns the files it wrote, or the lines of the refusal. Exit 7 is the plan's own refusal; a scan finding or a
 * drizzle-kit question is also 7 (the migration was refused); a drizzle-kit that fails is 3 (the gate's code).
 */
export function writeMigrations(appDir: string, plan: MigrationPlan): MigrationResult {
  if (plan.exitCode !== 0) return { ok: false, exit: plan.exitCode, lines: [...plan.errors, ...plan.refusals] };
  const written: string[] = [];
  const lines: string[] = [];
  const meta = join(appDir, DRIZZLE_DIR, "meta");

  if (plan.renameTables.length || plan.renameColumns.length) {
    const made = newCustomFile(appDir, "rename");
    if ("error" in made) return { ok: false, exit: 3, lines: [`- ${made.error}`] };
    const journal = JSON.parse(readFileSync(join(meta, "_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((e) => `${e.tag}.sql` === made.file)!;
    const snapFile = join(meta, `${String(entry.idx).padStart(4, "0")}_snapshot.json`);
    const { snapshot, constraintSql } = renameInSnapshot(JSON.parse(readFileSync(snapFile, "utf8")) as Json, plan.renameTables, plan.renameColumns);
    writeFileSync(snapFile, `${JSON.stringify(snapshot, null, 2)}\n`);
    writeFileSync(join(appDir, DRIZZLE_DIR, made.file), renameSql(plan.renameTables, plan.renameColumns, constraintSql));
    written.push(made.file);
    lines.push(`migration ${made.file}: ${plan.renameTables.length} table and ${plan.renameColumns.length} column renames`);
  }

  const before = new Set(sqlFiles(appDir));
  const gen = runKit(appDir, ["generate"]);
  if (gen.prompted)
    return {
      ok: false,
      exit: 7,
      lines: [
        '- drizzle-kit asked whether a column or table was renamed, and there is no terminal to answer. Say it in the spec: set "renamedFrom": "<old name>" on the renamed field or resource (or "deprecated": true on the old field and add a new one).',
      ],
    };
  if (gen.status !== 0) return { ok: false, exit: 3, lines: [`- drizzle-kit generate failed (exit ${gen.status}):`, ...gen.output.trim().split("\n").slice(-12)] };
  const generated = sqlFiles(appDir).filter((f) => !before.has(f));
  for (const f of generated) {
    const findings = scanSql(readFileSync(join(appDir, DRIZZLE_DIR, f), "utf8"), plan.allowed);
    if (findings.length) return { ok: false, exit: 7, lines: describeFindings(`${DRIZZLE_DIR}/${f}`, findings) };
    written.push(f);
    lines.push(`migration ${f}`);
  }

  if (plan.backfills.length) {
    const made = newCustomFile(appDir, "backfill");
    if ("error" in made) return { ok: false, exit: 3, lines: [`- ${made.error}`] };
    writeFileSync(join(appDir, DRIZZLE_DIR, made.file), backfillSql(plan.backfills));
    written.push(made.file);
    lines.push(`migration ${made.file}: ${plan.backfills.length} backfill${plan.backfills.length === 1 ? "" : "s"}`);
  }
  return { ok: true, files: written, lines };
}

// ---------------------------------------------------------------------------------------------------------------------
// baseline

/** The hash and time drizzle's migrator records for a migration: sha256 of the .sql text, the journal's `when`. */
export function migrationRecords(appDir: string): { tag: string; hash: string; when: number }[] {
  const journal = JSON.parse(readFileSync(join(appDir, DRIZZLE_DIR, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  return journal.entries.map((e) => ({ tag: e.tag, hash: sha256(readFileSync(join(appDir, DRIZZLE_DIR, `${e.tag}.sql`))), when: e.when }));
}

/**
 * Generate 0000 from the current schema when drizzle/ holds no migration. Returns the new file, or null when there already
 * was one.
 */
export function generateBaseline(appDir: string): { file: string | null } | { error: string } {
  if (sqlFiles(appDir).length > 0) return { file: null };
  const r = runKit(appDir, ["generate", "--name", "baseline"]);
  if (r.status !== 0 || r.prompted) return { error: r.output.trim().split("\n").slice(-6).join("\n") };
  return { file: sqlFiles(appDir)[0] ?? null };
}

/** The script that records every migration as applied in `drizzle.__drizzle_migrations` without running it. Runs inside the app. */
export const RECORD_APPLIED_SCRIPT = `
import { PGlite } from "@electric-sql/pglite";
const [dataDir, json] = process.argv.slice(2);
const records = JSON.parse(json);
const client = new PGlite(dataDir);
await client.exec('CREATE SCHEMA IF NOT EXISTS "drizzle"');
await client.exec('CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)');
const done = (await client.query('SELECT hash FROM "drizzle"."__drizzle_migrations"')).rows.map((r) => r.hash);
let n = 0;
for (const r of records) {
  if (done.includes(r.hash)) continue;
  await client.query('INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)', [r.hash, r.when]);
  n++;
}
await client.close();
console.log(n);
`;

/** Record the app's migrations as applied in the PGlite database at `dataDir`. Returns how many rows it added. */
export function recordApplied(appDir: string, dataDir: string): { added: number } | { error: string } {
  const records = migrationRecords(appDir).map(({ hash, when }) => ({ hash, when }));
  const script = join(appDir, "node_modules", ".record-applied.mjs");
  writeFileSync(script, RECORD_APPLIED_SCRIPT);
  const r = spawnSync(process.execPath, [script, dataDir, JSON.stringify(records)], { cwd: appDir, encoding: "utf8" });
  if (r.status !== 0) return { error: `${r.stderr}`.trim().split("\n").slice(-4).join("\n") };
  return { added: Number(r.stdout.trim()) };
}
