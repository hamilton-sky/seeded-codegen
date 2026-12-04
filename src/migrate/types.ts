// Safe migrations (WP3.3): the contract between the spec-level planner and everything that acts on its answer.
// A MigrationPlan is data: the CLI prints it, the gate acts on it, the MCP server returns it as JSON.

/** Exit code of a refused migration: a destructive or needs-default change without --allow-destructive. */
export const EXIT_MIGRATION_REFUSED = 7;

/** How risky a change is for rows that already exist. `rename` keeps every value. */
export type OpClass = "safe" | "needs-default" | "destructive" | "rename";

export type OpKind =
  | "add_table"
  | "drop_table"
  | "rename_table"
  | "add_column"
  | "drop_column"
  | "rename_column"
  | "change_type"
  | "make_required"
  | "make_optional"
  | "add_unique"
  | "drop_unique"
  | "narrow_limit"
  | "widen_limit"
  | "narrow_values"
  | "widen_values"
  | "add_compare"
  | "drop_compare"
  | "change_formula"
  | "change_ref"
  | "change_default"
  | "deprecate"
  | "undeprecate"
  | "backfill";

export type MigrationOp = {
  kind: OpKind;
  class: OpClass;
  /** The resource's name in the new spec (the old one for a dropped table). */
  resource: string;
  /** SQL table name (new name; the old one for a dropped table). */
  table: string;
  /** The spec field name the change is about (the new name; the old one for a dropped column). */
  field?: string;
  /** SQL column name, same rule. */
  column?: string;
  /** Renames: the old table / column SQL name. */
  fromTable?: string;
  fromColumn?: string;
  /** What changed, in plain words (used inside refusals). */
  detail: string;
  /** One printable line: `+ add column Ticket.priority`, `! drop column Ticket.notes`, `~ rename ...`. */
  line: string;
  /** The advice printed when this op is refused; absent for ops that are never refused. */
  refusal?: string;
  /** A column drop that follows a `deprecated: true` step (the contract half of expand/contract). */
  contract?: boolean;
};

/** Statements the SQL scan lets through: what the plan allowed. Keys are `table` or `table.column`. */
export type AllowedStatements = {
  dropTables: string[];
  dropColumns: string[];
  alterTypes: string[];
  setNotNull: string[];
  addUnique: string[];
};

/** A column or table rename the SQL writer must perform itself (drizzle-kit would prompt). */
export type RenameTable = { from: string; to: string; resource: string };
export type RenameColumn = { table: string; from: string; to: string; resource: string; field: string };
/** `UPDATE table SET column = CAST(from AS type)` after the column exists. */
export type Backfill = { table: string; column: string; from: string; sqlType: string; resource: string; field: string };

export type MigrationPlan = {
  ops: MigrationOp[];
  /** One "- " line per refused op (empty when nothing is refused or --allow-destructive was given). */
  refusals: string[];
  /** Problems with the spec pair itself (a renamedFrom that matches nothing, a backfillFrom of a missing field). Always refuse. */
  errors: string[];
  /** Advice that does not stop a build, for example a `renamedFrom` left in after it was applied. */
  notes: string[];
  allowDestructive: boolean;
  /** 0 when the plan may run, EXIT_MIGRATION_REFUSED when it may not. */
  exitCode: 0 | 7;
  renameTables: RenameTable[];
  renameColumns: RenameColumn[];
  backfills: Backfill[];
  allowed: AllowedStatements;
  /** True when the schema does not change at all. */
  empty: boolean;
};

/** One step of the history the manifest records: path -> sha256. */
export type HistoryHashes = Record<string, string>;
