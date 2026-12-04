// A resource's rows in the UI kit's Table: the first column is the record's title and links to its detail page; the
// others come from the page config: booleans and values fields are Badges, refs show the parent's title. With `selection`, a first
// column of Checkboxes ticks rows (its header ticks every row shown).
// Copied as is into every --ui app (src/web/runtime/data-table.tsx).
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { TableColumn } from "../ui/contract.ts";
import { Badge, Table } from "../ui/index.tsx";
import { formatDateTime, formatMoney, formatPercent } from "./values.ts";
import { displayOf, type FieldConfig, type ResourceConfig, type Row } from "./config.ts";
import { FileValue } from "./files.tsx";
import { Link, useLocation } from "./navigation.tsx";
import { useRefOptions, type RefOptions } from "./queries.tsx";
import { routeUrl, withParams } from "./router.ts";

/** A field's value as shown in a table cell or a description list. */
export function FieldValue({
  field,
  row,
  refs,
  resources,
  plain = false,
  badgeTestId,
  clamp = false,
}: {
  field: FieldConfig;
  row: Row;
  refs: RefOptions | null;
  resources: ResourceConfig[];
  /** No link to the parent: the value already sits inside a link. */
  plain?: boolean;
  /** The data-testid of a boolean's Badge. */
  badgeTestId?: string;
  /** A table cell: text takes two lines at most, with the full text in a title (the `ui-*` classes of the kit's text.css). */
  clamp?: boolean;
}): ReactNode {
  const value = row[field.name];
  if (value === null || value === undefined) return "";
  if (field.kind === "links") {
    if (refs === null || !Array.isArray(value)) return "";
    // Chips in label order, separated by spaces: the cell reads `Classic Fantasy`, the same whatever order the rows were linked in.
    const labels = value.map((id) => refs[field.name]?.find((o) => o.id === String(id))?.label ?? String(id)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const chips = labels.map((label, i) => (
      <span key={`${i}-${label}`}>
        {i > 0 ? " " : ""}
        <Badge tone="neutral">{label}</Badge>
      </span>
    ));
    return clamp ? (
      <span className="ui-clamp-2 ui-chips" title={labels.join(", ")}>
        {chips}
      </span>
    ) : (
      <span className="ui-chips">{chips}</span>
    );
  }
  if (field.kind === "select" && field.tones && typeof value === "string")
    return (
      <Badge data-testid={badgeTestId} tone={field.tones[value] ?? "neutral"}>
        {value}
      </Badge>
    );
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
    const shown = clamp ? <Clamped text={label} /> : label;
    return parent?.get && !plain ? <Link to={routeUrl({ page: "detail", path: parent.path, id })}>{shown}</Link> : shown;
  }
  if (field.kind === "datetime") return <span className="ui-num">{formatDateTime(value)}</span>;
  if (field.kind === "money") return <span className="ui-num">{formatMoney(value, field.currency ?? "EUR", field.scale ?? 2)}</span>;
  if (field.kind === "percent") return <span className="ui-num">{formatPercent(value)}</span>;
  if (field.kind === "tags") {
    const tags = Array.isArray(value) ? value.map(String) : [];
    // In a table cell the chips take two lines at most, the whole list in the title.
    const chips = (
      <span className="ui-tags">
        {tags.map((t, i) => (
          <span key={`${i}-${t}`}>
            {i > 0 ? " " : ""}
            <span className="ui-chip">{t}</span>
          </span>
        ))}
      </span>
    );
    // Chips wrap as boxes and escape a line clamp, so a table cell shows the tags as plain words (same text).
    return clamp ? (
      <span className="ui-clamp-2" title={tags.join(", ")}>
        {tags.join(" ")}
      </span>
    ) : (
      chips
    );
  }
  if (field.kind === "url") {
    const link = (
      <a className={clamp ? "ui-clamp-1" : "ui-wrap"} href={String(value)} rel="noreferrer noopener" target="_blank" title={String(value)}>
        {String(value)}
      </a>
    );
    return link;
  }
  // A phone number never breaks over lines in a table cell: its spaces would stack it one group per line.
  if (field.kind === "tel") return <a className={clamp ? "ui-nowrap" : undefined} href={`tel:${String(value).replace(/[^+\d]/g, "")}`}>{String(value)}</a>;
  if (field.kind === "file" || field.kind === "image") return <FileValue field={field} id={String(value)} small={clamp} />;
  const text = String(value);
  if (clamp && field.long) return <span className="ui-clamp-1" title={text}>{text}</span>;
  if (clamp) return field.kind === "number" || field.kind === "integer" ? <span className="ui-num">{text}</span> : <Clamped text={text} />;
  // On the detail page long text keeps its line breaks and wraps anywhere.
  return field.kind === "textarea" ? <div className="ui-prose">{text}</div> : text;
}

/** Text of two lines at most, the whole of it in the title. */
function Clamped({ text }: { text: string }) {
  return (
    <span className="ui-clamp-2" title={text}>
      {text}
    </span>
  );
}

/** The rows a table's Checkboxes tick: which are ticked, and what ticking one, or the header's, does. */
export type Selection = { selected: string[]; toggle: (id: string) => void; set: (ids: string[]) => void };

/** A native checkbox in the theme's accent, named by aria-label (a table cell has no room for a visible label). */
function Tick({ label, testId, checked, onChange }: { label: string; testId: string; checked: boolean; onChange: () => void }) {
  return <input aria-label={label} checked={checked} data-testid={testId} onChange={onChange} style={{ accentColor: "var(--ui-accent)", inlineSize: "1rem", blockSize: "1rem", margin: 0 }} type="checkbox" />;
}

/**
 * The rows in a Table with the data-testid `<p>-table`; each row gets `<p>-row-<id>` and each boolean cell a Badge
 * `<p>-badge-<f>`. the contract's Table takes no row props, so the row ids are set on its <tr>s after render.
 * With `selection`, the first column ticks rows: `<p>-select-<id>`, and `<p>-select-all` in its header.
 */
export function DataTable({
  resource,
  resources,
  rows,
  caption,
  omit,
  hideCaption = false,
  selection,
  sheetLinks = false,
}: {
  resource: ResourceConfig;
  resources: ResourceConfig[];
  rows: Row[];
  caption: string;
  /** A field not to show, e.g. the ref to the parent a nested table sits on. */
  omit?: string;
  /** The caption stays the table's accessible name but is not shown (the page heading already says it). */
  hideCaption?: boolean;
  selection?: Selection;
  /** The title links open the row in a side sheet over this list (`?open=<id>`), when the resource's detail is a sheet: only on the resource's own list. */
  sheetLinks?: boolean;
}) {
  const { pathname, search } = useLocation();
  const refs = useRefOptions(resource, resources);
  const wrap = useRef<HTMLDivElement>(null);
  const p = resource.path;
  // The title column comes first and links to the record. When one field is the title, its own column is that one.
  const titleField = resource.display.length === 1 ? resource.fields.find((f) => f.name === resource.display[0]) : undefined;
  // Long text stays on the detail page, unless it is all the resource has.
  const shown = resource.fields.filter((f) => f.name !== omit && f !== titleField);
  const short = shown.filter((f) => f.kind !== "textarea" || f.long);
  const fields = short.length ? short : shown;
  const columns: TableColumn<Row>[] = [
    {
      key: "__title",
      header: titleField?.label ?? resource.singular,
      align: "start",
      cell: (row: Row) => {
        const title = <Clamped text={displayOf(resource, row)} />;
        if (!resource.get) return title;
        const to = sheetLinks && resource.detail === "sheet" ? withParams(pathname, search, { open: row.id, mode: null }) : routeUrl({ page: "detail", path: p, id: row.id });
        return <Link to={to}>{title}</Link>;
      },
    },
    ...fields.map(
      (f): TableColumn<Row> => ({
        key: f.name,
        header: f.label,
        align: f.kind === "number" || f.kind === "integer" || f.kind === "percent" || f.kind === "money" ? "end" : "start",
        cell: (row: Row) => <FieldValue badgeTestId={`${p}-badge-${f.name}`} clamp field={f} refs={refs} resources={resources} row={row} />,
      }),
    ),
  ];
  if (selection) {
    const all = rows.length > 0 && rows.every((r) => selection.selected.includes(r.id));
    columns.unshift({
      key: "__select",
      header: <Tick checked={all} label={`Select every ${resource.singular.toLowerCase()} shown`} onChange={() => selection.set(all ? [] : rows.map((r) => r.id))} testId={`${p}-select-all`} />,
      cell: (row: Row) => (
        <Tick checked={selection.selected.includes(row.id)} label={`Select ${displayOf(resource, row)}`} onChange={() => selection.toggle(row.id)} testId={`${p}-select-${row.id}`} />
      ),
    });
  }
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
