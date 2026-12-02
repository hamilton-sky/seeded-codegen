// Renders server/tables/<module>.py (one SQLAlchemy Core Table per resource) and server/tables/__init__.py (the
// MetaData they share, with a naming convention so Alembic can match and drop named constraints). The database holds
// the rules as the TypeScript app's drizzle schema does (src/backend/render-drizzle.ts): NOT NULL, defaults, unique,
// foreign keys with their ON DELETE, and the min/max CHECKs named <table>_<column>_min|max.
import type { ApiModel } from "../../http/generate";
import { formulaSql } from "../../http/business";
import { columnName, moduleName, pyNum, pyStr, tableSqlName, tableVar } from "./names";
import { HEADER } from "./render-pydantic";

type ModelResource = ApiModel["resources"][number];
type ModelField = ModelResource["allFields"][number];

const COLUMN_TYPE = { string: "Text", number: "Float", integer: "Integer", boolean: "Boolean" } as const;

/** Fails, naming the resource, when a field would take one of the two generated columns. */
export function checkPythonNames(model: ApiModel): void {
  for (const r of model.resources) {
    // A path ending in _custom.py is the person's file to regeneration and the layout check: never written over.
    if (moduleName(r).endsWith("_custom")) throw new Error(`${r.name}: its Python module would be ${moduleName(r)}, and a file ending in _custom.py is the person's own, never generated; rename the resource.`);
    for (const f of [...r.allFields, ...r.serverFields])
      if (f.name === "id" || f.name === "createdAt") throw new Error(`${r.name}.${f.name} is generated; rename the field or ref that uses it.`);
  }
}

/** The server default of a field with a spec default: SQL the database fills in when the insert leaves it out. */
function serverDefault(f: ModelField): string {
  const d = f.default;
  if (typeof d === "string") return `server_default=${pyStr(d)}`;
  if (typeof d === "boolean") return `server_default=_sa.text(${pyStr(d ? "1" : "0")})`;
  return `server_default=_sa.text(${pyStr(pyNum(d as number))})`;
}

function column(f: ModelField, model: ApiModel): string {
  const args = [pyStr(columnName(f.name)), `_sa.${COLUMN_TYPE[f.type]}()`];
  // A computed field: the database works it out from the row's other columns and stores it, as Postgres does for the
  // TypeScript app (GENERATED ALWAYS AS ... STORED).
  if (f.formula) return `_sa.Column(${[...args, `_sa.Computed(${pyStr(formulaSql(f.formula, (name) => `"${columnName(name)}"`))}, persisted=True)`, "nullable=True"].join(", ")})`;
  if (f.isRef) {
    const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
    args.push(`_sa.ForeignKey(${pyStr(`${tableSqlName(parent.path)}.id`)}, ondelete=${pyStr(f.isRef.onDelete.toUpperCase())})`, "nullable=False");
    return `_sa.Column(${args.join(", ")})`;
  }
  args.push(`nullable=${f.optional ? "True" : "False"}`);
  if (f.default !== undefined) args.push(serverDefault(f));
  if (f.unique) args.push("unique=True");
  return `_sa.Column(${args.join(", ")})`;
}

export function renderSqlAlchemy(r: ModelResource, model: ApiModel): string {
  checkPythonNames(model);
  const sqlName = tableSqlName(r.path);
  const checks: string[] = [];
  // Every column: the client fields, then the server-set ones (state, readOnly, computed), as the drizzle schema has them.
  const columns = [...r.allFields, ...r.serverFields];
  for (const f of columns) {
    const col = columnName(f.name);
    if (f.min !== undefined) checks.push(`_sa.CheckConstraint(${pyStr(`"${col}" >= ${pyNum(f.min)}`)}, name=${pyStr(`${sqlName}_${col}_min`)})`);
    if (f.max !== undefined) checks.push(`_sa.CheckConstraint(${pyStr(`"${col}" <= ${pyNum(f.max)}`)}, name=${pyStr(`${sqlName}_${col}_max`)})`);
  }
  const out: string[] = [
    HEADER,
    ``,
    `The ${sqlName} table: ${r.name} rows. Its column names are the TypeScript app's (the fields in snake case).`,
    `"""`,
    ``,
    `import sqlalchemy as _sa`,
    ``,
    `from server.tables import metadata as _metadata`,
    `from server.tables import new_id as _new_id`,
    `from server.tables import now as _now`,
    ``,
    `${tableVar(r)} = _sa.Table(`,
    `    ${pyStr(sqlName)},`,
    `    _metadata,`,
    `    _sa.Column("id", _sa.Text(), primary_key=True, default=_new_id),`,
    `    _sa.Column("created_at", _sa.DateTime(), nullable=False, default=_now),`,
    ...columns.map((f) => `    ${column(f, model)},`),
    ...checks.map((c) => `    ${c},`),
    `)`,
  ];
  return `${out.join("\n")}\n`;
}

/** server/tables/__init__.py: the MetaData every table module adds its table to, and the two generated columns' values. */
export function renderTablesIndex(model: ApiModel): string {
  checkPythonNames(model);
  return `${[
    HEADER,
    ``,
    `The MetaData every table module adds its table to (${model.resources.map((r) => `server.tables.${moduleName(r)}`).join(", ")}).`,
    `Its naming convention names every constraint, so Alembic's autogenerate can match and drop them.`,
    `"""`,
    ``,
    `import uuid`,
    `from datetime import UTC, datetime`,
    ``,
    `import sqlalchemy as sa`,
    ``,
    `metadata = sa.MetaData(`,
    `    naming_convention={`,
    `        "ix": "%(table_name)s_%(column_0_name)s_index",`,
    `        "uq": "%(table_name)s_%(column_0_name)s_unique",`,
    `        "fk": "%(table_name)s_%(column_0_name)s_%(referred_table_name)s_id_fk",`,
    `        "pk": "%(table_name)s_pkey",`,
    `    }`,
    `)`,
    ``,
    ``,
    `def new_id() -> str:`,
    `    """A new row's id: a random UUID, as text (so an unknown id like "nope" is a 404, not a SQL error)."""`,
    `    return str(uuid.uuid4())`,
    ``,
    ``,
    `def now() -> datetime:`,
    `    """When a row is created, in UTC to the microsecond (stored without the zone)."""`,
    `    return datetime.now(UTC).replace(tzinfo=None)`,
  ].join("\n")}\n`;
}
