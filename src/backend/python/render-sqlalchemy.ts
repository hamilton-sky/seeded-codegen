// Renders server/tables/<module>.py (one SQLAlchemy Core Table per resource) and server/tables/__init__.py (the
// MetaData they share, with a naming convention so Alembic can match and drop named constraints). The database holds
// the rules as the TypeScript app's drizzle schema does (src/backend/render-drizzle.ts): NOT NULL, defaults, unique,
// foreign keys with their ON DELETE, and the min/max CHECKs named <table>_<column>_min|max. A computed column has one
// more CHECK, <table>_<column>_computed, refusing the rows Postgres cannot work it out for.
import type { ApiModel, ModelResource, ModelField } from "../../model/api-model";
import { compareCheckName, compareRules, SQL_OP } from "../../model/compare";
import { kindOf, msg } from "../../model/field-kinds";
import { formulaSql, formulaType, literal, type Formula, type SqlNumberType } from "../../http/business";
import { uniqueRules } from "../../model/rules";
import { whereSql } from "../render-constraints";
import { columnName, moduleName, pyNum, pyStr, safe, tableSqlName, tableVar } from "./names";
import { HEADER } from "./render-pydantic";

/** Fails, naming the resource, when a field would take one of the two generated columns. */
export function checkPythonNames(model: ApiModel): void {
  for (const r of model.resources) {
    // A path ending in _custom.py is the person's file to regeneration and the layout check: never written over.
    // server/tables/auth.py holds the sign-in tables (auth.providers), and server/auth_custom.py is the person's identify() (auth.custom).
    if ((model.auth?.providers || model.auth?.custom) && moduleName(r) === "auth") throw new Error(`${r.name}: its Python module would be auth, which the spec's auth uses (server/tables/auth.py with auth.providers, server/auth_custom.py with auth.custom); rename the resource.`);
    if (model.webhooks.length > 0 && moduleName(r) === "webhook_outbox") throw new Error(`${r.name}: its Python module would be webhook_outbox, which the spec's webhooks use (server/tables/webhook_outbox.py); rename the resource.`);
    if (model.jobs.some((j) => j.custom) && moduleName(r) === "jobs") throw new Error(`${r.name}: its Python module would be jobs, whose jobs_custom.py holds the spec's custom jobs; rename the resource.`);
    if (moduleName(r).endsWith("_custom")) throw new Error(`${r.name}: its Python module would be ${moduleName(r)}, and a file ending in _custom.py is the person's own, never generated; rename the resource.`);
    for (const f of [...r.allFields, ...r.serverFields])
      if (f.name === "id" || f.name === "createdAt") throw new Error(`${r.name}.${f.name} is generated; rename the field or ref that uses it.`);
  }
}

/** The server default of a field with a spec default: SQL the database fills in when the insert leaves it out. */
function serverDefault(f: ModelField): string {
  const d = f.default;
  const own = kindOf(f).sqlalchemyDefault;
  if (own) return `server_default=_sa.text(${pyStr(own(f))})`;
  if (typeof d === "string") return `server_default=${pyStr(d)}`;
  if (typeof d === "boolean") return `server_default=_sa.text(${pyStr(d ? "1" : "0")})`;
  return `server_default=_sa.text(${pyStr(pyNum(d as number))})`;
}

function column(f: ModelField, model: ApiModel): string {
  const k = kindOf(f);
  const args = [pyStr(columnName(f.name)), k.sqlalchemyType ? k.sqlalchemyType(f) : `_sa.${k.types.sqlalchemy}()`];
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
  // A unique value compared without case is a unique index on lower(column) (see indexes), not a column constraint.
  if (f.unique && !f.ignoreCase) args.push("unique=True");
  return `_sa.Column(${args.join(", ")})`;
}

/** A record number's column: the server writes it on create, and no two rows share one. */
function numberColumn(f: ModelField): string {
  return `_sa.Column(${[pyStr(columnName(f.name)), `_sa.${kindOf(f).types.sqlalchemy}()`, "nullable=False", "unique=True"].join(", ")})`;
}

/** The unique indexes of the table (unique together, with a condition, without case), as statements after the table. */
function indexes(r: ModelResource, sqlName: string): string[] {
  return uniqueRules(r, sqlName).map((u) => {
    const keys = u.fields.map((f) => (u.folded.includes(f) ? `_sa.func.lower(${tableVar(r)}.c[${pyStr(columnName(f.name))}])` : `${tableVar(r)}.c[${pyStr(columnName(f.name))}]`));
    const where = u.where === undefined ? "" : `, sqlite_where=_sa.text(${pyStr(whereSql(u.where, (b) => (b ? "1" : "0")).map((p) => (typeof p === "string" ? p : `"${columnName(p.col)}"`)).join(""))})`;
    return `_sa.Index(${[pyStr(u.name), ...keys].join(", ")}, unique=True${where})`;
  });
}

/** SQLite's test that a value fits the Postgres type of a formula step; numeric has no bounds to check. */
const RANGE: Partial<Record<SqlNumberType, string>> = {
  int4: "BETWEEN -2147483648 AND 2147483647",
  int8: "BETWEEN -9223372036854775808 AND 9223372036854775807",
  float8: "BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308",
};

/**
 * The CHECK of a computed column. SQLite works out a formula where Postgres raises (a division by zero is null,
 * integers run to 64 bits, a float overflows to infinity or underflows to 0), so the CHECK refuses the rows the
 * TypeScript app's database refuses (business.ts formulaFails): each division's divisor is not 0 unless its numerator
 * is null; each int4, int8 and float8 step is inside its type; a float8 product or quotient of non-zero values is not
 * 0; the value fits the column. A step with a null side is null, and a CHECK that is null passes, as Postgres does.
 */
function computedCheck(f: ModelField, r: ModelResource): string {
  const types = new Map([...r.allFields, ...r.serverFields].map((x) => [x.name, x.type]));
  const fieldType = (name: string): string => types.get(name)!;
  const sql = (g: Formula): string => formulaSql(g, (name) => `"${columnName(name)}"`);
  const conditions = new Set<string>();
  const walk = (g: Formula): void => {
    // A field is checked by its own column; a literal, its minuses folded in, is one constant to Postgres.
    if (g.kind === "field" || literal(g) !== undefined) return;
    if (g.kind === "neg") walk(g.arg);
    if (g.kind === "op") {
      walk(g.left);
      walk(g.right);
      const divisor = literal(g.right);
      if (g.op === "/" && (divisor === undefined || divisor === 0))
        conditions.add(literal(g.left) !== undefined ? `${sql(g.right)} <> 0` : `${sql(g.right)} <> 0 OR ${sql(g.left)} IS NULL`);
    }
    const t = formulaType(g, fieldType);
    if (RANGE[t]) conditions.add(`${sql(g)} ${RANGE[t]}`);
    if (t === "float8" && g.kind === "op" && (g.op === "*" || g.op === "/")) {
      // A product (or quotient) underflows when it is 0 though its sides (its numerator) are not: each side named once.
      const sides = g.op === "*" ? [g.left, g.right] : [g.left];
      if (!sides.some((x) => literal(x) === 0)) {
        const terms = new Set([`${sql(g)} = 0`, ...sides.filter((x) => literal(x) === undefined).map((x) => `${sql(x)} <> 0`)]);
        conditions.add(`NOT (${[...terms].join(" AND ")})`);
      }
    }
  };
  const formula = f.formula!;
  walk(formula);
  if (formula.kind !== "field") conditions.add(`${sql(formula)} ${RANGE[f.type === "integer" ? "int4" : f.type === "money" ? "int8" : "float8"]}`);
  return [...conditions].map((c) => `(${c})`).join(" AND ");
}

export function renderSqlAlchemy(r: ModelResource, model: ApiModel): string {
  checkPythonNames(model);
  const sqlName = tableSqlName(r.path);
  const checks: string[] = [];
  // Every column: the client fields, then the server-set ones (state, readOnly, computed), as the drizzle schema has them.
  const columns = [...r.allFields, ...r.serverFields];
  // The computed CHECKs first: Postgres works the generated columns out before it checks the row, so its error is the
  // one the TypeScript app answers with when a row breaks both. SQLite checks them in the CREATE TABLE's order, which
  // is this one: server/schema.py has migrations create each table by SQLAlchemy's DDL for it.
  for (const f of columns.filter((x) => x.formula))
    checks.push(`_sa.CheckConstraint(${pyStr(computedCheck(f, r))}, name=${pyStr(`${sqlName}_${columnName(f.name)}_computed`)})`);
  for (const f of columns) {
    const col = columnName(f.name);
    for (const l of kindOf(f).limits(f)) {
      if (l.expr && l.expr.sqlite === undefined) continue; // a Postgres-only CHECK: the Python app is SQLite
      const test = l.expr ? l.expr.sqlite!.replaceAll("{col}", `"${col}"`) : `${l.of === "length" ? `length("${col}")` : `"${col}"`} ${l.op} ${pyNum(l.value)}`;
      checks.push(`_sa.CheckConstraint(${pyStr(test)}, name=${pyStr(`${sqlName}_${col}_${l.rule}`)})`);
    }
  }
  // Rules between two columns: a CHECK is null (and passes) while either is null, as the rule skips an empty side.
  for (const rule of compareRules(r))
    checks.push(`_sa.CheckConstraint(${pyStr(`"${columnName(rule.left.name)}" ${SQL_OP[rule.op]} "${columnName(rule.right.name)}"`)}, name=${pyStr(compareCheckName(sqlName, rule))})`);
  const out: string[] = [
    HEADER,
    ``,
    `The ${sqlName} table: ${r.name} rows. Its column names are the TypeScript app's (the fields in snake case).`,
    `"""`,
    ``,
    `import sqlalchemy as _sa`,
    ``,
    ...([...columns, ...r.deprecatedFields].some((f) => kindOf(f).sqlalchemyType?.(f).startsWith("_kinds.")) ? [`from server import kinds as _kinds`] : []),
    `from server.tables import metadata as _metadata`,
    `from server.tables import new_id as _new_id`,
    `from server.tables import now as _now`,
    ``,
    `${tableVar(r)} = _sa.Table(`,
    `    ${pyStr(sqlName)},`,
    `    _metadata,`,
    `    _sa.Column("id", _sa.Text(), primary_key=True, default=_new_id),`,
    `    _sa.Column("created_at", _sa.DateTime(), nullable=False, default=_now),`,
    ...columns.map((f) => `    ${f.server === "number" ? numberColumn(f) : column(f, model)},`),
    // A deprecated field is only a nullable column, kept until the field is dropped.
    ...r.deprecatedFields.map((f) => `    ${column(f, model)},  # deprecated`),
    ...(r.archive ? [`    _sa.Column("archived_at", _sa.DateTime(), nullable=True),`] : []),
    ...checks.map((c) => `    ${c},`),
    `)`,
    ...(uniqueRules(r, sqlName).length ? [``, ...indexes(r, sqlName)] : []),
  ];
  // A many-to-many link: a join table holding one row per pair, deleted with either side, as the TypeScript app's.
  for (const j of r.joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    out.push(
      ``,
      `# The ${j.label} of a ${r.name}: one row per ${r.name} and ${target.name} linked.`,
      `${safe(j.table)} = _sa.Table(`,
      `    ${pyStr(j.table)},`,
      `    _metadata,`,
      `    _sa.Column(${pyStr(j.ownColumn)}, _sa.Text(), _sa.ForeignKey(${pyStr(`${sqlName}.id`)}, ondelete="CASCADE"), nullable=False),`,
      `    _sa.Column(${pyStr(j.otherColumn)}, _sa.Text(), _sa.ForeignKey(${pyStr(`${tableSqlName(target.path)}.id`)}, ondelete="CASCADE"), nullable=False),`,
      `    _sa.PrimaryKeyConstraint(${pyStr(j.ownColumn)}, ${pyStr(j.otherColumn)}),`,
      `    _sa.Index(${pyStr(`${j.table}_${j.otherColumn}_index`)}, ${pyStr(j.otherColumn)}),`,
      `)`,
    );
  }
  return `${out.join("\n")}\n`;
}

/** server/tables/__init__.py: the MetaData every table module adds its table to, and the two generated columns' values. */
export function renderTablesIndex(model: ApiModel): string {
  checkPythonNames(model);
  return `${[
    HEADER,
    ``,
    `The MetaData every table module adds its table to (${[...model.resources.map((r) => `server.tables.${moduleName(r)}`), ...(model.auth?.providers ? ["server.tables.auth"] : []), ...(model.webhooks.length > 0 ? ["server.tables.webhook_outbox"] : [])].join(", ")}).`,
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
    `# What the error handler says when the database refuses a write the models did not catch: the TypeScript app's`,
    `# src/db/messages.ts, by the same keys (server/http.py reads it from here).`,
    `metadata.info["db_messages"] = {`,
    ...dbMessages(model),
    `}`,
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

/** The entries of `metadata.info["db_messages"]`: the same keys and messages as the TypeScript app's src/db/messages.ts. */
function dbMessages(model: ApiModel): string[] {
  const entries: string[] = [];
  const seen = new Set<string>();
  const entry = (key: string, message: string, field: string): void => {
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(`    ${pyStr(key)}: {"message": ${pyStr(message)}, "field": ${pyStr(field)}},`);
  };
  for (const r of model.resources) {
    const sqlName = tableSqlName(r.path);
    for (const f of [...r.allFields, ...r.serverFields]) {
      const col = columnName(f.name);
      for (const l of kindOf(f).limits(f)) entry(`check:${sqlName}_${col}_${l.rule}`, l.message, f.name);
      if ((f.unique && !f.ignoreCase) || f.server === "number") entry(`unique:${sqlName}.${col}`, msg.unique(r, f), f.name);
      if (f.isRef) entry(`fk:${sqlName}.${col}`, msg.noParent(model.resources.find((p) => p.name === f.isRef!.resource)!), f.name);
    }
    for (const rule of compareRules(r)) entry(`check:${compareCheckName(sqlName, rule)}`, rule.message, rule.left.name);
    // A unique index: SQLite names an expression index (`index 'name'`) and lists the columns of a plain one.
    for (const u of uniqueRules(r, sqlName)) {
      entry(`unique:${u.name}`, u.message, u.fields[0]!.name);
      if (u.folded.length === 0) entry(`unique:${sqlName}.${u.fields.map((f) => columnName(f.name)).join(",")}`, u.message, u.fields[0]!.name);
    }
  }
  return entries;
}
