// What a TypeScript router writes for a list's query string (filters, search, sort) and for many-to-many links: the
// code of each as lines, and the imports it needs. Code strings only; nothing here runs in the app. The runtime half is
// backend-runtime/list.ts and list-parse.ts; python/render-fastapi.ts writes the same behaviour for the Python app.
import type { ApiModel, ModelResource } from "../model/api-model";
import { scaleFor } from "../model/kinds/money";
import { filterType, msg } from "../model/field-kinds";
import { tableConst } from "./names";
import { columnOf } from "./render-rules";

const q = (s: string): string => JSON.stringify(s);

/** The table const of a resource: `schema.posts`. */
export const tableOfResource = (r: Pick<ModelResource, "path">): string => `schema.${tableConst(r.path)}`;

/** The join table's const: `schema.posts_tags` (its SQL name). */
export const joinTable = (table: string): string => `schema.${table}`;

/** What list's query string needs imported, and the lines that read it. */
export type ListQuery = {
  lines: string[];
  /** The name of the WHERE variable the lines define, or "" when the list has no conditions. */
  where: string;
  /** ORDER BY terms to put first: a `sorted` spread, or nothing. */
  sorted: boolean;
  drizzle: string[];
  list: string[];
};

/**
 * The filters, `?q=` and `?sort=` of a list route as code: one `where` from every kind of condition (exact, any, range,
 * contains, search, links) and a `sorted` array of ORDER BY terms to put before the default ones.
 */
export function listQuery(r: ModelResource, model: ApiModel, query = "req.query"): ListQuery {
  const col = (field: string): string => `${tableOfResource(r)}.${field}`;
  const conditions: string[] = [];
  const drizzle = new Set<string>();
  const list = new Set<string>();
  const kinds = (match: string) => r.filterSpecs.filter((f) => f.match === match && !f.link);

  const exact = kinds("exact");
  if (exact.length) {
    list.add("filterWhere");
    conditions.push(`filterWhere(${query}, { ${exact.map((f) => `${f.field}: [${col(f.field)}, ${q(filterType(columnOf(r, f.field)!))}]`).join(", ")} })`);
  }
  const any = kinds("any");
  if (any.length) {
    list.add("anyWhere");
    conditions.push(`anyWhere(${query}, { ${any.map((f) => `${f.field}: [${col(f.field)}, ${q(columnOf(r, f.field) ? filterType(columnOf(r, f.field)!) : "string")}]`).join(", ")} })`);
  }
  const ranges = kinds("range");
  if (ranges.length) {
    list.add("rangeWhere");
    conditions.push(`rangeWhere(${query}, { ${ranges.map((f) => `${f.field}: [${col(f.field)}, ${q(f.range!)}${f.range === "money" ? `, ${scaleFor(columnOf(r, f.field)! as never)}` : ""}]`).join(", ")} })`);
  }
  const contains = kinds("contains");
  if (contains.length) {
    list.add("containsWhere");
    conditions.push(`containsWhere(${query}, { ${contains.map((f) => `${f.field}: ${col(f.field)}`).join(", ")} })`);
  }
  if (r.searchFields.length) {
    list.add("searchWhere");
    conditions.push(`searchWhere(${query}, [${r.searchFields.map(col).join(", ")}])`);
  }
  if (r.joins.length) {
    list.add("linkWhere");
    const entries = r.joins.map((j) => `${j.field}: { table: ${joinTable(j.table)}, own: ${joinTable(j.table)}.${j.ownProp}, other: ${joinTable(j.table)}.${j.otherProp}, id: ${col("id")} }`);
    conditions.push(`linkWhere(${query}, { ${entries.join(", ")} })`);
  }
  // A single condition keeps its name; several are and-ed (and() skips the ones that add nothing).
  const lines: string[] = [];
  let where = "";
  if (conditions.length === 1) lines.push(`const where = ${conditions[0]};`);
  else if (conditions.length > 1) {
    drizzle.add("and");
    lines.push(`const where = and(${conditions.join(", ")});`);
  }
  if (conditions.length) where = "where";

  let sorted = false;
  if (r.sortFields.length) {
    list.add("sortOrder");
    const text = (name: string): boolean => name !== "createdAt" && columnOf(r, name)?.type === "string" && columnOf(r, name)?.format !== "date";
    lines.push(`const sorted = sortOrder(${query}, { ${r.sortFields.map((n) => `${n}: [${col(n)}, ${text(n)}]`).join(", ")} });`);
    sorted = true;
  }
  return { lines, where, sorted, drizzle: [...drizzle], list: [...list] };
}

/** Whether the resource has anything a response adds to its rows: aggregates, link ids. */
export const decorates = (r: ModelResource): boolean => r.aggs.length > 0 || r.joins.length > 0;

/**
 * The code of the join helpers at the top of the router: one `set<Link>` per many-to-many link. With workspaces the ids
 * must be rows of the caller's workspace (a link never joins two workspaces); it answers the ids it replaced, sorted,
 * for the audit log.
 */
export function linkHelpers(r: ModelResource, model: ApiModel, workspaces = false): string[] {
  const out: string[] = [];
  for (const j of r.joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    const t = tableOfResource(target);
    const jt = joinTable(j.table);
    out.push(
      ``,
      `/** Replaces the ${j.label} of one ${r.name} with \`ids\` in the caller's transaction: an id that is not a ${target.name}${workspaces ? " of the workspace" : ""} is a 400 naming ${j.field}, and nothing changes. Answers the ids it replaced. */`,
      `async function set${r.name}${j.field[0]!.toUpperCase()}${j.field.slice(1)}(q: Db | Tx, ${workspaces ? "ws: string, " : ""}id: string, ids: string[]): Promise<string[]> {`,
      `  if (ids.length) {`,
      `    const known = new Set((await q.select({ id: ${t}.id }).from(${t}).where(${workspaces ? `scoped(${t}, ws, inArray(${t}.id, ids))` : `inArray(${t}.id, ids)`})).map((x) => x.id));`,
      `    if (ids.some((x) => !known.has(x))) throw new HttpError(400, ${q(msg.noParent(target))}, ${q(j.field)});`,
      `  }`,
      `  const was = (await q.select({ id: ${jt}.${j.otherProp} }).from(${jt}).where(eq(${jt}.${j.ownProp}, id))).map((x) => x.id).sort();`,
      `  await q.delete(${jt}).where(eq(${jt}.${j.ownProp}, id));`,
      `  if (ids.length) await q.insert(${jt}).values([...new Set(ids)].map((${j.otherProp}) => ({ ${j.ownProp}: id, ${j.otherProp} })));`,
      `  return was;`,
      `}`,
    );
  }
  return out;
}

/** The name of the helper that sets one link. */
export const setLinkName = (r: ModelResource, field: string): string => `set${r.name}${field[0]!.toUpperCase()}${field.slice(1)}`;
