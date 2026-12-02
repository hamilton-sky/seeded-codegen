// A resource's rows in the UI kit's Table: the columns come from the page config, booleans are Badges, refs
// show the parent's display value, and the first column links to the row's detail page.
// Copied as is into every --ui app (src/web/runtime/data-table.tsx).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { TableColumn } from "../ui/contract.ts";
import { Badge, Table } from "../ui/index.tsx";
import { displayOf, type FieldConfig, type ResourceConfig, type Row } from "./config.ts";
import { Link } from "./navigation.tsx";
import { routeUrl } from "./router.ts";

/** Per ref field, the parent rows as options: `{ id, label }`, in the parent list's order. */
export type RefOptions = Record<string, { id: string; label: string }[]>;

/**
 * Loads, for each ref field of `resource`, every row of its parent (page by page when the parent paginates).
 * A parent without a list has no options; its field then shows and takes the id.
 */
export function useRefOptions(resource: ResourceConfig, resources: ResourceConfig[]): RefOptions | null {
  const [options, setOptions] = useState<RefOptions | null>(null);
  useEffect(() => {
    let live = true;
    const refs = resource.fields.filter((f) => f.kind === "ref");
    Promise.all(
      refs.map(async (f): Promise<[string, { id: string; label: string }[]]> => {
        const parent = resources.find((r) => r.path === f.ref);
        if (!parent?.list) return [f.name, []];
        const rows = await parent.api.listAll();
        return [f.name, rows.map((row) => ({ id: row.id, label: displayOf(parent, row) }))];
      }),
    ).then(
      (entries) => {
        if (live) setOptions(Object.fromEntries(entries));
      },
      // A parent list that fails leaves the ids showing; the page's own request reports any real problem.
      () => {
        if (live) setOptions({});
      },
    );
    return () => {
      live = false;
    };
  }, [resource, resources]);
  return options;
}

/** A field's value as shown in a table cell or a description list. */
export function FieldValue({
  field,
  row,
  refs,
  resources,
  plain = false,
  badgeTestId,
}: {
  field: FieldConfig;
  row: Row;
  refs: RefOptions | null;
  resources: ResourceConfig[];
  /** No link to the parent: the value already sits inside a link. */
  plain?: boolean;
  /** The data-testid of a boolean's Badge. */
  badgeTestId?: string;
}): ReactNode {
  const value = row[field.name];
  if (value === null || value === undefined) return "";
  if (field.kind === "boolean")
    return (
      <Badge data-testid={badgeTestId} tone={value === true ? "success" : "neutral"}>
        {value === true ? "Yes" : "No"}
      </Badge>
    );
  if (field.kind === "ref") {
    if (refs === null) return "";
    const id = String(value);
    const label = refs[field.name]?.find((o) => o.id === id)?.label ?? id;
    const parent = resources.find((r) => r.path === field.ref);
    return parent?.get && !plain ? <Link to={routeUrl({ page: "detail", path: parent.path, id })}>{label}</Link> : label;
  }
  return String(value);
}

/**
 * The rows in a Table with the data-testid `<p>-table`; each row gets `<p>-row-<id>` and each boolean cell a Badge
 * `<p>-badge-<f>`. the contract's Table takes no row props, so the row ids are set on its <tr>s after render.
 */
export function DataTable({
  resource,
  resources,
  rows,
  caption,
  omit,
  hideCaption = false,
}: {
  resource: ResourceConfig;
  resources: ResourceConfig[];
  rows: Row[];
  caption: string;
  /** A field not to show, e.g. the ref to the parent a nested table sits on. */
  omit?: string;
  /** The caption stays the table's accessible name but is not shown (the page heading already says it). */
  hideCaption?: boolean;
}) {
  const refs = useRefOptions(resource, resources);
  const wrap = useRef<HTMLDivElement>(null);
  const p = resource.path;
  // Long text stays on the detail page, unless it is all the resource has.
  const shown = resource.fields.filter((f) => f.name !== omit);
  const short = shown.filter((f) => f.kind !== "textarea");
  const fields = short.length ? short : shown;
  const columns: TableColumn<Row>[] = fields.map((f, i) => ({
    key: f.name,
    header: f.label,
    align: f.kind === "number" || f.kind === "integer" ? "end" : "start",
    cell: (row: Row) => {
      const linked = i === 0 && resource.get;
      const blank = row[f.name] === null || row[f.name] === undefined || row[f.name] === "";
      const value = linked && blank ? row.id : <FieldValue badgeTestId={`${p}-badge-${f.name}`} field={f} plain={linked} refs={refs} resources={resources} row={row} />;
      return linked ? <Link to={routeUrl({ page: "detail", path: p, id: row.id })}>{value}</Link> : value;
    },
  }));
  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll("tbody > tr") ?? [];
    trs.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${p}-row-${row.id}`);
    });
  });
  return (
    <div ref={wrap}>
      <Table caption={caption} columns={columns} data-testid={`${p}-table`} empty="No records yet" hideCaption={hideCaption} rowKey={(row) => row.id} rows={rows} />
    </div>
  );
}
