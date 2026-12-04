// Renders src/db/<kebab>-schema.ts (one drizzle pgTable per resource) and src/db/schema.ts (re-exports them all).
import { hasWorkspaces, type ApiModel, type ModelResource, type ModelField } from "../model/api-model";
import { compareCheckName, compareRules, SQL_OP } from "../model/compare";
import { KINDS, kindOf, msg } from "../model/field-kinds";
import { formulaSql } from "../http/business";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { JS_RESERVED_WORDS } from "../shared/naming";
import { uniqueRules, numberRule } from "../model/rules";
import { columnOf, idColumnOf, idKindOf, kebab, tableConst, tableNameOf } from "./names";
import { drizzleIndexes } from "./render-constraints";

/** Names a table const must not take: every name a schema file declares or imports, and JavaScript's reserved words. */
const TAKEN = new Set(["pgTable", "check", "index", "sql", "id", "createdAt", ...Object.values(KINDS).map((k) => k.types.drizzle), ...JS_RESERVED_WORDS]);
/** What the sign-in tables (src/db/auth-schema.ts) export, which a resource's table const must not take when the spec has `auth.providers`. */
const LOGIN_TAKEN = new Set(["user", "session", "account", "verification"]);
/** What the workspace tables (src/db/workspace-schema.ts) export, which a resource's table const must not take when the spec has `auth.workspaces`. */
const WORKSPACE_TAKEN = new Set(["workspace", "membership", "activeWorkspace"]);

/** Fails, naming the resource, when the generated names would clash or not compile. */
function checkNames(model: ApiModel): void {
  const consts = new Map<string, string>();
  for (const r of model.resources) {
    const c = tableConst(r.path);
    if (!/^[A-Za-z_$][\w$]*$/.test(c)) throw new Error(`${r.name}: path "${r.path}" gives "${c}", which is not a valid table name; use single dashes between words and no dash at the end.`);
    if (model.auth?.providers && LOGIN_TAKEN.has(c)) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", which the sign-in tables use (auth.providers); choose another path.`);
    if (hasWorkspaces(model) && WORKSPACE_TAKEN.has(c)) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", which the workspace tables use (auth.workspaces); choose another path.`);
    if (TAKEN.has(c)) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", which the generated schema cannot use; choose another path.`);
    const other = consts.get(c);
    if (other) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", the same as ${other}; choose another path.`);
    consts.set(c, r.name);
    for (const f of [...r.allFields, ...r.serverFields])
      if (f.name === "id" || f.name === "createdAt") throw new Error(`${r.name}.${f.name} is generated; rename the field or ref that uses it.`);
      else if (f.name === "workspaceId" && hasWorkspaces(model)) throw new Error(`${r.name}.${f.name} is generated (the workspace the row belongs to); rename the field or ref that uses it.`);
    for (const j of r.joins) {
      const clash = consts.get(j.table);
      if (clash || TAKEN.has(j.table)) throw new Error(`${r.name}.${j.field}: the join table "${j.table}" would take the name of ${clash ?? "a name the generated schema uses"}; rename a resource's path.`);
      consts.set(j.table, `${r.name}.${j.field}`);
    }
  }
}

/** A column that holds a row's id of another table (a foreign key, a link table's column): the parent's id type, its own name. */
const idTypeCode = (kind: "text" | "uuid" | "integer", name: string): string => `${kind === "integer" ? "intRef" : kind}(${JSON.stringify(name)})`;

/** The table's own primary key: `id: id()`, `id: uuidId("sku")`, `id: intId("order_id")`. The property is `id` whatever the column is called. */
function idColumn(r: ModelResource): string {
  const kind = idKindOf(r);
  const name = idColumnOf(r);
  const fn = kind === "integer" ? "intId" : kind === "uuid" ? "uuidId" : "id";
  return `${fn}(${name === "id" && kind === "text" ? "" : JSON.stringify(name)})`;
}

function column(f: ModelField, r: ModelResource, model: ApiModel): string {
  const own = kindOf(f).drizzleColumn;
  const name = columnOf(f);
  const parentOf = f.isRef ? model.resources.find((p) => p.name === f.isRef!.resource)! : undefined;
  let s = parentOf ? idTypeCode(idKindOf(parentOf), name) : own ? own.builder(f, name) : `${kindOf(f).types.drizzle}(${JSON.stringify(name)})`;
  const columnIn = (field: string): string => {
    const found = [...r.allFields, ...r.serverFields].find((x) => x.name === field);
    return columnOf(found ?? { name: field });
  };
  // A computed field: Postgres works it out from the row's other columns and stores it (GENERATED ALWAYS AS ... STORED).
  if (f.formula) return `${s}.generatedAlwaysAs(sql\`${formulaSql(f.formula, (name) => `"${columnIn(name)}"`)}\`)`;
  if (f.server === "owner") return `${s}.notNull()`;
  // A record number: the server writes it on create, and no two rows share one.
  if (f.server === "number") return hasWorkspaces(model) ? `${s}.notNull()` : `${s}.notNull().unique()`;
  if (f.isRef) {
    const parent = parentOf!;
    return `${s}.notNull().references(() => ${tableConst(parent.path)}.id, { onDelete: ${JSON.stringify(f.isRef.onDelete)} })`;
  }
  if (!f.optional) s += ".notNull()";
  if (f.default !== undefined) s += `.default(${own?.default ? own.default(f) : JSON.stringify(f.default)})`;
  // A unique value compared without case is a unique index on lower(column), not a column constraint (see drizzleIndexes).
  // With workspaces a unique value is unique per workspace: a composite constraint in the table's extras, not here.
  if (f.unique && !f.ignoreCase && !hasWorkspaces(model)) s += ".unique()";
  return s;
}

export function renderDrizzle(r: ModelResource, model: ApiModel): string {
  checkNames(model);
  const table = tableConst(r.path);
  const sqlName = tableNameOf(r);
  const checks: string[] = [];
  const columns = [...r.allFields, ...r.serverFields];
  for (const f of columns) {
    const col = columnOf(f);
    for (const l of kindOf(f).limits(f)) {
      if (l.expr) continue; // a CHECK of one dialect only (SQLite's format check): Postgres types hold the rule themselves
      checks.push(`check(${JSON.stringify(`${sqlName}_${col}_${l.rule}`)}, sql\`${l.of === "length" ? `length(\${t.${f.name}})` : `\${t.${f.name}}`} ${l.op} ${l.value}\`)`);
    }
    // A list of tags is searched with array operators: a GIN index serves them.
    if (kindOf(f).id === "tags") checks.push(`index(${JSON.stringify(`${sqlName}_${col}_gin`)}).using("gin", t.${f.name})`);
  }
  // Rules between two columns: a CHECK is null (and passes) while either is null, as the rule skips an empty side.
  for (const rule of compareRules(r))
    checks.push(`check(${JSON.stringify(compareCheckName(sqlName, rule))}, sql\`\${t.${rule.left.name}} ${SQL_OP[rule.op]} \${t.${rule.right.name}}\`)`);
  const ws = hasWorkspaces(model);
  const fromCore = (f: ModelField): boolean => (kindOf(f).drizzleColumn?.from ?? "pg-core") === "pg-core";
  const joins = r.joins.map((j) => ({ j, target: model.resources.find((x) => x.name === j.target)! }));
  const usesIndex = columns.some((f) => kindOf(f).id === "tags") || joins.length > 0 || ws;
  // Unique per workspace: (workspace_id, column), named so the error handler can say which field it was.
  const wsExtras = ws ? [...columns.filter((x) => (x.unique && !x.ignoreCase) || x.server === "number").map((f) => `unique(${JSON.stringify(`${sqlName}_workspace_id_${columnOf(f)}_unique`)}).on(t.workspaceId, t.${f.name})`), `index(${JSON.stringify(`${sqlName}_workspace_id_idx`)}).on(t.workspaceId)`] : [];
  const indexes = [...wsExtras, ...drizzleIndexes(r, sqlName, ws)];
  // A deprecated field is only a nullable column: no checks, no index, nothing the API reads.
  const kept = r.deprecatedFields;
  const idKinds = (kind: "text" | "uuid" | "integer"): { pg: string[]; helper: string[] } => (kind === "text" ? { pg: ["text"], helper: [] } : kind === "uuid" ? { pg: ["uuid"], helper: [] } : { pg: [], helper: ["intRef"] });
  const refKinds = columns.filter((f) => f.isRef).map((f) => idKinds(idKindOf(model.resources.find((p) => p.name === f.isRef!.resource)!)));
  const joinKinds = joins.flatMap(({ j }) => [idKinds(j.ownIdKind), idKinds(j.otherIdKind)]);
  const types = [...new Set([...[...columns, ...kept].filter((f) => fromCore(f) && !f.isRef).map((f) => kindOf(f).types.drizzle), ...[...refKinds, ...joinKinds].flatMap((k) => k.pg), ...(ws ? ["text"] : []), ...(usesIndex ? ["index"] : []), ...(r.archive ? ["timestamp"] : [])])].sort();
  const keyHelper = idKindOf(r) === "integer" ? "intId" : idKindOf(r) === "uuid" ? "uuidId" : "id";
  const columnHelpers = [...new Set([keyHelper, "createdAt", ...[...refKinds, ...joinKinds].flatMap((k) => k.helper)])];
  const ownTypes = [...new Set([...columns, ...kept].filter((f) => !fromCore(f)).map((f) => kindOf(f).types.drizzle))].sort();
  const needsSql = checks.length > 0 || indexes.some((i) => i.includes("sql`")) || columns.some((f) => f.formula || (f.default !== undefined && kindOf(f).drizzleColumn?.default));
  const parents = [...new Set(r.allFields.filter((f) => f.isRef).map((f) => f.isRef!.resource))].map((name) => model.resources.find((p) => p.name === name)!);

  const out: string[] = [HEADER];
  out.push(`import { ${["pgTable", ...types.filter((t) => t !== "index"), ...(usesIndex ? ["index"] : []), ...(checks.some((c) => c.startsWith("check(")) ? ["check"] : []), ...(joins.length ? ["primaryKey"] : []), ...(indexes.some((i) => i.startsWith("uniqueIndex(")) ? ["uniqueIndex"] : []), ...(indexes.some((i) => i.startsWith("unique(")) ? ["unique"] : [])].join(", ")} } from "drizzle-orm/pg-core";`);
  if (needsSql) out.push(`import { sql } from "drizzle-orm";`);
  if (ownTypes.length) out.push(`import { ${ownTypes.join(", ")} } from "./column-types.ts";`);
  out.push(`import { ${columnHelpers.join(", ")} } from "./columns.ts";`);
  if (ws) out.push(`import { workspace } from "./workspace-schema.ts";`);
  for (const p of parents) out.push(`import { ${tableConst(p.path)} } from "./${kebab(p.name)}-schema.ts";`);
  // The linked resources' tables: a cycle (two resources linking each other) is fine, the references are lazy.
  for (const { target } of joins) if (!parents.includes(target) && target !== r) out.push(`import { ${tableConst(target.path)} } from "./${kebab(target.name)}-schema.ts";`);
  out.push(
    ``,
    `export const ${table} = pgTable(`,
    `  ${JSON.stringify(sqlName)},`,
    `  {`,
    `    id: ${idColumn(r)},`,
    `    createdAt: createdAt(),`,
    ...(ws ? [`    workspaceId: text("workspace_id").notNull().references(() => workspace.id),`] : []),
    ...columns.map((f) => `    ${f.name}: ${column(f, r, model)},`),
    ...kept.map((f) => `    ${f.name}: ${column(f, r, model)}, // deprecated: kept until the field is dropped`),
    // The archive's own column: when the row was archived, null while it is not.
    ...(r.archive ? [`    archivedAt: timestamp("archived_at", { withTimezone: true }),`] : []),
    `  },`,
  );
  if (checks.length || indexes.length) out.push(`  (t) => [`, ...[...checks, ...indexes].map((c) => `    ${c},`), `  ],`);
  out.push(`);`, ``, `export type ${r.name} = typeof ${table}.$inferSelect;`);
  // A many-to-many link: a join table holding one row per pair, deleted with either side.
  for (const { j, target } of joins)
    out.push(
      ``,
      `/** The ${j.label} of a ${r.name}: one row per ${r.name} and ${target.name} linked. */`,
      `export const ${j.table} = pgTable(`,
      `  ${JSON.stringify(j.table)},`,
      `  {`,
      `    ${j.ownProp}: ${idTypeCode(j.ownIdKind, j.ownColumn)}.notNull().references(() => ${table}.id, { onDelete: "cascade" }),`,
      `    ${j.otherProp}: ${idTypeCode(j.otherIdKind, j.otherColumn)}.notNull().references(() => ${tableConst(target.path)}.id, { onDelete: "cascade" }),`,
      `  },`,
      `  (t) => [primaryKey({ columns: [t.${j.ownProp}, t.${j.otherProp}] }), index(${JSON.stringify(`${j.table}_${j.otherColumn}_index`)}).on(t.${j.otherProp})],`,
      `);`,
    );
  return `${out.join("\n")}\n`;
}

/** src/db/schema.ts: every table file, in model order (parents before children). */
export function renderSchemaIndex(model: ApiModel): string {
  checkNames(model);
  const outbox = model.webhooks.length ? [`export * from "./webhook-outbox-schema.ts";`] : [];
  const sequences = model.resources.some((r) => numberRule(r)) ? [`export * from "./number-sequences-schema.ts";`] : [];
  const login = model.auth?.providers ? [`export * from "./auth-schema.ts";`] : [];
  const workspaces = hasWorkspaces(model) ? [`export * from "./workspace-schema.ts";`] : [];
  const audit = model.audit ? [`export * from "./audit-schema.ts";`] : [];
  return `${[HEADER, ...model.resources.map((r) => `export * from "./${kebab(r.name)}-schema.ts";`), ...outbox, ...sequences, ...login, ...workspaces, ...audit].join("\n")}\n`;
}

/**
 * src/db/messages.ts: what the error handler says when the database refuses a write the zod schemas did not catch (a
 * hook, a job, a PATCH that crosses a rule): the constraint's name, `<table>.<column>` for a unique value or a
 * reference, mapped to the message and the field it is about.
 */
export function renderDbMessages(model: ApiModel): string {
  const entries: string[] = [];
  const entry = (key: string, message: string, field: string): void => void entries.push(`  ${JSON.stringify(key)}: { message: ${JSON.stringify(message)}, field: ${JSON.stringify(field)} },`);
  for (const r of model.resources) {
    const sqlName = tableNameOf(r);
    for (const f of [...r.allFields, ...r.serverFields]) {
      const col = columnOf(f);
      for (const l of kindOf(f).limits(f)) entry(`check:${sqlName}_${col}_${l.rule}`, l.message, f.name);
      if ((f.unique && !f.ignoreCase) || f.server === "number") entry(`unique:${sqlName}.${col}`, msg.unique(r, f), f.name);
      if (f.isRef) entry(`fk:${sqlName}.${col}`, msg.noParent(model.resources.find((p) => p.name === f.isRef!.resource)!), f.name);
    }
    for (const rule of compareRules(r)) entry(`check:${compareCheckName(sqlName, rule)}`, rule.message, rule.left.name);
    // A unique index is named by Postgres in the error (`constraint`), so its message is found by that name.
    for (const u of uniqueRules(r, sqlName)) entry(`unique:${u.name}`, u.message, u.fields[0]!.name);
  }
  return `${[HEADER, `import type { DbMessage } from "../server/http.ts";`, ``, `/** The app's messages for the constraints it declares (see registerDbMessages in src/server/http.ts). */`, `export const DB_MESSAGES: Record<string, DbMessage> = {`, ...entries, `};`].join("\n")}\n`;
}
