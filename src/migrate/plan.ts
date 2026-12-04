// The spec-level migration planner: the previous applied spec against the new one, as a MigrationPlan. Pure and
// synchronous, so the CLI, the gate, the MCP server and the tests all call the same function. Reading the snapshot
// from disk is the caller's job (see drizzle.ts `readAppliedSpec`).
import { classify } from "./classify";
import { EXIT_MIGRATION_REFUSED, type AllowedStatements, type MigrationOp, type MigrationPlan } from "./types";
import { schemaView } from "./view";

export type PlanOptions = { allowDestructive?: boolean };

const keyOf = (op: MigrationOp): string => (op.column ? `${op.table}.${op.column}` : op.table);

/** What the SQL scan may let through, derived from the ops the plan allowed (destructive ones only count with the flag). */
function allowedStatements(ops: readonly MigrationOp[]): AllowedStatements {
  const a: AllowedStatements = { dropTables: [], dropColumns: [], alterTypes: [], setNotNull: [], addUnique: [] };
  for (const op of ops) {
    if (op.class !== "destructive") continue;
    if (op.kind === "drop_table") a.dropTables.push(op.table);
    else if (op.kind === "drop_column") a.dropColumns.push(keyOf(op));
    else if (op.kind === "change_type") a.alterTypes.push(keyOf(op)), a.dropColumns.push(keyOf(op));
    else if (op.kind === "change_formula") a.dropColumns.push(keyOf(op));
    else if (op.kind === "make_required") a.setNotNull.push(keyOf(op));
    else if (op.kind === "add_unique") a.addUnique.push(keyOf(op));
  }
  return a;
}

/** Plan the change from `previous` (the last applied spec) to `next`. Either may be any JSON; a spec with no resources has no tables. */
export function planMigration(previous: unknown, next: unknown, options: PlanOptions = {}): MigrationPlan {
  const allowDestructive = options.allowDestructive === true;
  const c = classify(schemaView(previous), schemaView(next));
  const refusing = c.ops.filter((op) => op.refusal !== undefined);
  const refusals = allowDestructive ? [] : refusing.map((op) => `- ${op.refusal}`);
  const errors = c.errors.map((e) => `- ${e}`);
  const allowedOps = allowDestructive ? c.ops : c.ops.filter((op) => op.refusal === undefined);
  const exitCode = errors.length > 0 || refusals.length > 0 ? EXIT_MIGRATION_REFUSED : 0;
  const notes = [...c.notes];
  if (allowDestructive && refusing.some((op) => op.class === "needs-default"))
    notes.push("--allow-destructive applies a required column with no default as written; it fails while the table holds rows (the migration is one transaction, so nothing is half-applied).");
  return {
    ops: c.ops,
    refusals,
    errors,
    notes,
    allowDestructive,
    exitCode,
    renameTables: c.renameTables,
    renameColumns: c.renameColumns,
    backfills: c.backfills,
    allowed: allowedStatements(allowedOps),
    empty: c.ops.length === 0,
  };
}

/** The plan as lines for a terminal: one per op (with its class), then notes, then the refusals or errors. */
export function formatPlan(plan: MigrationPlan): string[] {
  if (plan.empty && plan.errors.length === 0) return ["migration plan: no database changes"];
  const lines = ["migration plan:", ...plan.ops.map((op) => `  [${op.class}] ${op.line}`)];
  for (const n of plan.notes) lines.push(`  note: ${n}`);
  if (plan.errors.length) lines.push("refused:", ...plan.errors);
  if (plan.refusals.length) lines.push("refused (exit 7):", ...plan.refusals);
  return lines;
}
