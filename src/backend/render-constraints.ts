// The code of the data rules for the TypeScript backend: the unique indexes of src/db/<kebab>-schema.ts, and the
// `check<T>Rules` function of a router that looks at other rows after a write (no overlap, capacity, monotonic). The
// Python counterpart is src/backend/python/render-constraints.ts. Code strings only; nothing here runs in the app.
import type { ModelResource } from "../model/api-model";
import { capacityRules, monotonicRules, overlapRules, uniqueRules } from "../model/rules";
import { conditionParts, whereEntries } from "../http/business";
import type { Where } from "../http/spec";
import { snake, tableConst } from "./names";
import { whereCode } from "./render-rules";

const q = (s: string): string => JSON.stringify(s);

/** A piece of a SQL condition: text, or a column to put in by name. */
export type SqlPart = string | { col: string };

/** A scalar as a SQL literal; a boolean as `bool` writes it (true/false for Postgres, 1/0 for SQLite). */
function literal(v: unknown, bool: (b: boolean) => string): string {
  if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
  if (typeof v === "boolean") return bool(v);
  return String(v);
}

/** A Where as SQL, with every value written into the text (an index cannot take parameters): parts to join. */
export function whereSql(where: Where | undefined, bool: (b: boolean) => string): SqlPart[] {
  const parts: SqlPart[] = [];
  for (const [name, cond] of whereEntries(where)) {
    const { key, value } = conditionParts(cond);
    if (parts.length) parts.push(" AND ");
    const c: SqlPart = { col: name };
    if (key === "in") parts.push(c, ` IN (${(value as unknown[]).map((x) => literal(x, bool)).join(", ")})`);
    else parts.push(c, ` ${{ eq: "=", not: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" }[key]} ${literal(value, bool)}`);
  }
  return parts;
}

/** Parts as the inside of a drizzle `sql` template: columns are `${t.<name>}`, the text is escaped. */
export function drizzleSql(parts: SqlPart[]): string {
  return parts.map((p) => (typeof p === "string" ? p.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") : `\${t.${p.col}}`)).join("");
}

/** The unique indexes of a table, as lines of its drizzle `(t) => [...]` list. */
export function drizzleIndexes(r: ModelResource, sqlName: string, workspaces = false): string[] {
  return uniqueRules(r, sqlName).map((u) => {
    // With workspaces a value is unique per workspace: the workspace is the index's first key.
    const keys = [...(workspaces ? ["t.workspaceId"] : []), ...u.fields.map((f) => (u.folded.includes(f) ? `sql\`lower(\${t.${f.name}})\`` : `t.${f.name}`))];
    const where = u.where === undefined ? "" : `.where(sql\`${drizzleSql(whereSql(u.where, (b) => (b ? "true" : "false")))}\`)`;
    return `uniqueIndex(${q(u.name)}).on(${keys.join(", ")})${where}`;
  });
}

/** What the check function and the router import. */
export type Needs = { drizzle: Set<string>; rules: Set<string>; http: Set<string> };

/**
 * `check<T>Rules(tx, row)`: each no-overlap, capacity and monotonic rule against the stored row, in a transaction: a
 * rule that is broken throws the HttpError that answers the request, and the transaction undoes the write.
 */
export function checkFunction(r: ModelResource, model: { resources: ModelResource[] }, needs: Needs, workspaces = false): string[] {
  const T = r.name;
  const t = `schema.${tableConst(r.path)}`;
  // With workspaces a rule compares a row only with the rows of its own workspace.
  const wsPer = workspaces ? [`[${t}.workspaceId, row.workspaceId]`] : [];
  const conds = (where: Where | undefined): string => {
    if (workspaces) {
      needs.drizzle.add("and").add("eq");
      const use = new Set<string>();
      const parts = where === undefined ? [] : whereCode(where, r, t, use);
      for (const u of use) needs.drizzle.add(u);
      return `and(eq(${t}.workspaceId, row.workspaceId), ${parts.join(", ")})`.replace(", )", ")");
    }
    if (where === undefined) return "undefined";
    const use = new Set<string>();
    const parts = whereCode(where, r, t, use);
    for (const u of use) needs.drizzle.add(u);
    needs.drizzle.add("and");
    return parts.length > 1 ? `and(${parts.join(", ")})` : (parts[0] ?? "undefined");
  };
  const out: string[] = [
    `/** The rules of ${T} that look at other rows, checked on the stored row inside the write's transaction: a throw undoes the write. */`,
    `async function check${T}Rules(tx: RuleTx, row: schema.${T}): Promise<void> {`,
  ];
  needs.http.add("HttpError");
  needs.rules.add("type Tx as RuleTx");
  for (const o of overlapRules(r)) {
    needs.rules.add("overlapFound");
    out.push(
      `  if (`,
      `    await overlapFound(`,
      `      tx,`,
      `      { table: ${t}, id: ${t}.id, start: ${t}.${o.start.name}, end: ${t}.${o.end.name}, per: [${[...wsPer, ...o.per.map((f) => `[${t}.${f.name}, row.${f.name}]`)].join(", ")}], where: ${conds(o.where)}, key: ${q(`${r.path}:overlap:${o.n}`)} },`,
      `      { id: row.id, start: row.${o.start.name}, end: row.${o.end.name} },`,
      `    )`,
      `  )`,
      `    throw new HttpError(409, ${q(o.message)}, ${q(o.start.name)});`,
    );
  }
  for (const c of capacityRules(r)) {
    needs.rules.add("capacityBreak").add("fill");
    const parent = typeof c.max === "object" ? model.resources.find((p) => p.name === (c.max as { resource: string }).resource)! : undefined;
    const pt = parent ? `schema.${tableConst(parent.path)}` : "";
    const max = typeof c.max === "number" ? String(c.max) : `{ table: ${pt}, id: ${pt}.id, column: ${pt}.${(c.max as { field: string }).field} }`;
    const mode = c.op === "count" ? [] : c.op === "sum" ? [`value: ${t}.${c.field!.name}`] : [`own: row.${c.field!.name}`];
    out.push(
      `  {`,
      `    const hit = await capacityBreak(`,
      `      tx,`,
      `      { table: ${t}, id: ${t}.id, per: ${t}.${c.per.name}, perValue: row.${c.per.name}, mode: ${q(c.op)}, ${mode.length ? `${mode[0]}, ` : ""}where: ${conds(c.where)}, max: ${max}, key: ${q(`${r.path}:capacity:${c.n}`)} },`,
      `      row,`,
      `    );`,
      `    if (hit) throw new HttpError(${c.op === "each" ? 400 : 409}, fill(${q(c.message)}, hit), ${q(c.op === "count" ? c.per.name : c.field!.name)});`,
      `  }`,
    );
  }
  for (const m of monotonicRules(r)) {
    needs.rules.add("monotonicBreak").add("fill");
    const by = m.by ? `${t}.${m.by.name}` : `${t}.createdAt`;
    const byValue = m.by ? `row.${m.by.name}` : `row.createdAt`;
    out.push(
      `  {`,
      `    const hit = await monotonicBreak(`,
      `      tx,`,
      `      { table: ${t}, id: ${t}.id, value: ${t}.${m.field.name}, by: ${by}, per: [${[...wsPer, ...m.per.map((f) => `[${t}.${f.name}, row.${f.name}]`)].join(", ")}], strict: ${m.strict}, key: ${q(`${r.path}:monotonic:${m.n}`)} },`,
      `      { id: row.id, value: row.${m.field.name}, by: ${byValue} },`,
      `    );`,
      `    if (hit) throw new HttpError(400, fill(hit.side === "low" ? ${q(m.low)} : ${q(m.high)}, { previous: hit.other, next: hit.other }), ${q(m.field.name)});`,
      `  }`,
    );
  }
  out.push(`}`);
  return out;
}

/** The column name of a field, as the database has it. */
export const columnSql = (name: string): string => snake(name);
