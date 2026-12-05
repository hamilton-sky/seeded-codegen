// The Python half of safe migrations (WP3.4), the part that is pure TypeScript: the text of migrations/hints.py.
//
// Alembic's autogenerate cannot tell a rename from a drop plus an add, and python-runtime/server/schema.py rebuilds a
// SQLite table by copying the columns both versions hold. Without a hint a renamed column's values would be dropped, so
// the generator writes what the planner knows: this file. RebuildTable reads it (a follow-up, listed in
// docs/migrations.md) and copies old_col -> new_col, and fills a backfilled column with its SQL expression during the copy.
//
//   RENAMES        table -> {new column: old column}                    (the table's new name)
//   TABLE_RENAMES  new table -> old table
//   BACKFILLS      table -> {new column: SQL expression over the old table's columns}
//
// Hints are consumed once: they describe the pending change only, so after the migration is applied and the spec's
// renamedFrom / backfillFrom keys are removed the file is rendered empty again. Same plan, same bytes.
import { PY_BACKEND_DOCSTRING } from "../shared/headers";
import type { MigrationPlan } from "./types";

export const HINTS_PATH = "migrations/hints.py";

const SQLITE_TYPE: Record<string, string> = { text: "TEXT", "double precision": "REAL", integer: "INTEGER", boolean: "INTEGER" };

const py = (s: string): string => JSON.stringify(s);

function dict(entries: [string, string][], indent: string): string {
  if (entries.length === 0) return "{}";
  return `{\n${entries.map(([k, v]) => `${indent}    ${py(k)}: ${v},`).join("\n")}\n${indent}}`;
}

/** A table's {new: old} column renames, from the plan, keys sorted. */
export function renameHints(plan: Pick<MigrationPlan, "renameColumns">): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const r of plan.renameColumns) (out[r.table] ??= {})[r.to] = r.from;
  return out;
}

export function backfillHints(plan: Pick<MigrationPlan, "backfills">): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const b of plan.backfills) (out[b.table] ??= {})[b.column] = `CAST("${b.from}" AS ${SQLITE_TYPE[b.sqlType] ?? "TEXT"})`;
  return out;
}

const nested = (m: Record<string, Record<string, string>>): string =>
  dict(
    Object.keys(m)
      .sort()
      .map((t) => [t, dict(Object.keys(m[t]!).sort().map((c) => [c, py(m[t]![c]!)] as [string, string]), "    ")] as [string, string]),
    "",
  );

/** The text of migrations/hints.py for a plan (an empty plan gives the empty file the first generation writes). */
export function renderHints(plan: Pick<MigrationPlan, "renameColumns" | "renameTables" | "backfills">): string {
  const tables = Object.fromEntries(plan.renameTables.map((t) => [t.to, t.from]));
  return `${[
    `${PY_BACKEND_DOCSTRING}`,
    ``,
    `What the next migration needs that a schema diff cannot see: renames and backfills. server/schema.py reads this`,
    `module. Each entry is consumed once; remove renamedFrom / backfillFrom from the spec after the migration ran.`,
    `"""`,
    ``,
    `# table -> {new column: old column}`,
    `RENAMES: dict[str, dict[str, str]] = ${nested(renameHints(plan))}`,
    ``,
    `# new table -> old table`,
    `TABLE_RENAMES: dict[str, str] = ${dict(Object.keys(tables).sort().map((k) => [k, py(tables[k]!)] as [string, string]), "")}`,
    ``,
    `# table -> {new column: SQL expression over the old table's columns}`,
    `BACKFILLS: dict[str, dict[str, str]] = ${nested(backfillHints(plan))}`,
  ].join("\n")}\n`;
}
