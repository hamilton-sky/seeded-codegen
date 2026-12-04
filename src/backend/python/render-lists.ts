// What a FastAPI router writes for a list's query string (filters, search, sort) and for many-to-many links, as lines of
// Python. Code strings only. src/backend/render-lists.ts writes the same behaviour for the TypeScript app; the runtime
// half is python-runtime/server/listing.py.
import type { ApiModel, ModelResource } from "../../model/api-model";
import { scaleFor } from "../../model/kinds/money";
import { filterType, msg } from "../../model/field-kinds";
import { columnOf } from "../render-rules";
import { attrName, columnName, moduleName, pyStr, safe, tableVar } from "./names";

const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;
const tableRef = (r: ModelResource): string => `${tableMod(r)}.${tableVar(r)}`;
const col = (r: ModelResource, field: string): string => `${tableRef(r)}.c[${pyStr(columnName(field))}]`;

/** The join table as the router names it: the table module of the resource that declares the link, and the table's variable. */
export const joinRef = (r: ModelResource, table: string): string => `${tableMod(r)}.${safe(table)}`;

/** The name of a link's helper functions: `set_tag_ids`. */
export const setLinkFn = (field: string): string => `set_${attrName(field)}`;

/** The filters, `?q=` and `?sort=` of a list route as code. */
export type ListQuery = {
  lines: string[];
  /** Whether `where` is defined. */
  hasWhere: boolean;
  /** Whether `sorted_by` (ORDER BY terms to put first) is defined. */
  sorted: boolean;
  listing: string[];
};

/** `params` names the query the filters read: `request.query_params`, or a copy with `me` worked out (see server/rules.py `me_query`). */
export function listQuery(r: ModelResource, params = "request.query_params"): ListQuery {
  const listing = new Set<string>();
  const conditions: string[] = [];
  const of = (match: string) => r.filterSpecs.filter((f) => f.match === match && !f.link);
  const exact = of("exact");
  if (exact.length) {
    listing.add("filter_where");
    conditions.push(`filter_where(${params}, {${exact.map((f) => `${pyStr(f.field)}: (${col(r, f.field)}, ${pyStr(filterType(columnOf(r, f.field)!))})`).join(", ")}})`);
  }
  const any = of("any");
  if (any.length) {
    listing.add("any_where");
    conditions.push(`any_where(${params}, {${any.map((f) => `${pyStr(f.field)}: (${col(r, f.field)}, ${pyStr(columnOf(r, f.field) ? filterType(columnOf(r, f.field)!) : "string")})`).join(", ")}})`);
  }
  const ranges = of("range");
  if (ranges.length) {
    listing.add("range_where");
    conditions.push(`range_where(${params}, {${ranges.map((f) => `${pyStr(f.field)}: (${col(r, f.field)}, ${pyStr(f.range!)}${f.range === "money" ? `, ${scaleFor(columnOf(r, f.field)! as never)}` : ""})`).join(", ")}})`);
  }
  const contains = of("contains");
  if (contains.length) {
    listing.add("contains_where");
    conditions.push(`contains_where(${params}, {${contains.map((f) => `${pyStr(f.field)}: ${col(r, f.field)}`).join(", ")}})`);
  }
  if (r.searchFields.length) {
    listing.add("search_where");
    conditions.push(`search_where(${params}, [${r.searchFields.map((n) => col(r, n)).join(", ")}])`);
  }
  if (r.joins.length) {
    listing.add("link_where");
    const entries = r.joins.map((j) => {
      const jt = joinRef(r, j.table);
      return `${pyStr(j.field)}: (${jt}, ${jt}.c[${pyStr(j.ownColumn)}], ${jt}.c[${pyStr(j.otherColumn)}], ${col(r, "id")})`;
    });
    conditions.push(`link_where(${params}, {${entries.join(", ")}})`);
  }
  const lines: string[] = [];
  if (conditions.length === 1 && exact.length === 1 && conditions[0]!.startsWith("filter_where")) {
    // The shape the exact filters have always had.
    lines.push(`found_where = ${conditions[0]}`, `where = sa.true() if found_where is None else found_where`);
  } else if (conditions.length) {
    lines.push(`conditions = [c for c in (${conditions.join(", ")}${conditions.length === 1 ? "," : ""}) if c is not None]`, `where = sa.and_(sa.true(), *conditions)`);
  }
  let sorted = false;
  if (r.sortFields.length) {
    listing.add("sort_order");
    const text = (name: string): boolean => name !== "createdAt" && columnOf(r, name)?.type === "string" && columnOf(r, name)?.format !== "date";
    lines.push(`sorted_by = sort_order(${params}, {${r.sortFields.map((n) => `${pyStr(n)}: (${col(r, n)}, ${text(n) ? "True" : "False"})`).join(", ")}})`);
    sorted = true;
  }
  return { lines, hasWhere: conditions.length > 0, sorted, listing: [...listing] };
}

/** Whether the resource has anything a response adds to its rows: aggregates, link ids. */
export const decorates = (r: ModelResource): boolean => r.aggs.length > 0 || r.joins.length > 0;

/**
 * The `set_<link>(conn, row_id, ids)` helper of each link, as lines inside `router()` (4 spaces in). With workspaces the
 * ids must be rows of the caller's workspace (a link never joins two workspaces); with the audit log it answers the ids
 * it replaced, sorted.
 */
export function linkHelpers(r: ModelResource, model: ApiModel, workspaces = false, audited = false): string[] {
  const out: string[] = [];
  for (const j of r.joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    const t = tableRef(target);
    const jt = joinRef(r, j.table);
    const known = workspaces ? `scoped(${t}, ws, ${t}.c["id"].in_(ids))` : `${t}.c["id"].in_(ids)`;
    out.push(
      ``,
      `    def ${setLinkFn(j.field)}(conn: sa.Connection, ${workspaces ? "ws: str, " : ""}row_id: str, ids: list[str])${audited ? " -> list[str]" : " -> None"}:`,
      `        """Replaces the ${j.label} of one ${r.name} with \`ids\`: an id that is not a ${target.name}${workspaces ? " of the workspace" : ""} is a 400 naming ${j.field}, and nothing changes.${audited ? " Answers the ids it replaced." : ""}"""`,
      `        if ids:`,
      `            known = set(conn.execute(sa.select(${t}.c["id"]).where(${known})).scalars())`,
      `            if any(i not in known for i in ids):`,
      `                raise HttpError(400, ${pyStr(msg.noParent(target))}, ${pyStr(j.field)})`,
      ...(audited ? [`        was = sorted(conn.execute(sa.select(${jt}.c[${pyStr(j.otherColumn)}]).where(${jt}.c[${pyStr(j.ownColumn)}] == row_id)).scalars())`] : []),
      `        conn.execute(sa.delete(${jt}).where(${jt}.c[${pyStr(j.ownColumn)}] == row_id))`,
      `        if ids:`,
      `            conn.execute(sa.insert(${jt}), [{${pyStr(j.ownColumn)}: row_id, ${pyStr(j.otherColumn)}: i} for i in ids])`,
      ...(audited ? [`        return was`] : []),
    );
  }
  return out;
}
