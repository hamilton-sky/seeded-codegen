// Renders src/db/<kebab>-schema.ts (one drizzle pgTable per resource) and src/db/schema.ts (re-exports them all).
import type { ApiModel, ModelResource, ModelField } from "../model/api-model";
import { formulaSql } from "../http/business";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { JS_RESERVED_WORDS } from "../shared/naming";
import { kebab, snake, tableConst, tableSqlName } from "./names";

const COLUMN_TYPE = { string: "text", number: "doublePrecision", integer: "integer", boolean: "boolean" } as const;

/** Names a table const must not take: every name a schema file declares or imports, and JavaScript's reserved words. */
const TAKEN = new Set(["pgTable", "check", "sql", "id", "createdAt", ...Object.values(COLUMN_TYPE), ...JS_RESERVED_WORDS]);

/** Fails, naming the resource, when the generated names would clash or not compile. */
function checkNames(model: ApiModel): void {
  const consts = new Map<string, string>();
  for (const r of model.resources) {
    const c = tableConst(r.path);
    if (!/^[A-Za-z_$][\w$]*$/.test(c)) throw new Error(`${r.name}: path "${r.path}" gives "${c}", which is not a valid table name; use single dashes between words and no dash at the end.`);
    if (TAKEN.has(c)) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", which the generated schema cannot use; choose another path.`);
    const other = consts.get(c);
    if (other) throw new Error(`${r.name}: path "${r.path}" gives the table name "${c}", the same as ${other}; choose another path.`);
    consts.set(c, r.name);
    for (const f of [...r.allFields, ...r.serverFields])
      if (f.name === "id" || f.name === "createdAt") throw new Error(`${r.name}.${f.name} is generated; rename the field or ref that uses it.`);
  }
}

function column(f: ModelField, model: ApiModel): string {
  let s = `${COLUMN_TYPE[f.type]}(${JSON.stringify(snake(f.name))})`;
  // A computed field: Postgres works it out from the row's other columns and stores it (GENERATED ALWAYS AS ... STORED).
  if (f.formula) return `${s}.generatedAlwaysAs(sql\`${formulaSql(f.formula, (name) => `"${snake(name)}"`)}\`)`;
  if (f.server === "owner") return `${s}.notNull()`;
  if (f.isRef) {
    const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
    return `${s}.notNull().references(() => ${tableConst(parent.path)}.id, { onDelete: ${JSON.stringify(f.isRef.onDelete)} })`;
  }
  if (!f.optional) s += ".notNull()";
  if (f.default !== undefined) s += `.default(${JSON.stringify(f.default)})`;
  if (f.unique) s += ".unique()";
  return s;
}

export function renderDrizzle(r: ModelResource, model: ApiModel): string {
  checkNames(model);
  const table = tableConst(r.path);
  const sqlName = tableSqlName(r.path);
  const checks: string[] = [];
  const columns = [...r.allFields, ...r.serverFields];
  for (const f of columns) {
    const col = snake(f.name);
    if (f.min !== undefined) checks.push(`check(${JSON.stringify(`${sqlName}_${col}_min`)}, sql\`\${t.${f.name}} >= ${f.min}\`)`);
    if (f.max !== undefined) checks.push(`check(${JSON.stringify(`${sqlName}_${col}_max`)}, sql\`\${t.${f.name}} <= ${f.max}\`)`);
  }
  const types = [...new Set(columns.map((f) => COLUMN_TYPE[f.type]))].sort();
  const needsSql = checks.length > 0 || columns.some((f) => f.formula);
  const parents = [...new Set(r.allFields.filter((f) => f.isRef).map((f) => f.isRef!.resource))].map((name) => model.resources.find((p) => p.name === name)!);

  const out: string[] = [HEADER];
  out.push(`import { ${["pgTable", ...types, ...(checks.length ? ["check"] : [])].join(", ")} } from "drizzle-orm/pg-core";`);
  if (needsSql) out.push(`import { sql } from "drizzle-orm";`);
  out.push(`import { id, createdAt } from "./columns.ts";`);
  for (const p of parents) out.push(`import { ${tableConst(p.path)} } from "./${kebab(p.name)}-schema.ts";`);
  out.push(
    ``,
    `export const ${table} = pgTable(`,
    `  ${JSON.stringify(sqlName)},`,
    `  {`,
    `    id: id(),`,
    `    createdAt: createdAt(),`,
    ...columns.map((f) => `    ${f.name}: ${column(f, model)},`),
    `  },`,
  );
  if (checks.length) out.push(`  (t) => [`, ...checks.map((c) => `    ${c},`), `  ],`);
  out.push(`);`, ``, `export type ${r.name} = typeof ${table}.$inferSelect;`);
  return `${out.join("\n")}\n`;
}

/** src/db/schema.ts: every table file, in model order (parents before children). */
export function renderSchemaIndex(model: ApiModel): string {
  checkNames(model);
  const outbox = model.webhooks.length ? [`export * from "./webhook-outbox-schema.ts";`] : [];
  return `${[HEADER, ...model.resources.map((r) => `export * from "./${kebab(r.name)}-schema.ts";`), ...outbox].join("\n")}\n`;
}
