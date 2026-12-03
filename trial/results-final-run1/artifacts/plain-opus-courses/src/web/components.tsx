import { useLayoutEffect, useRef } from "react";
import { Skeleton, Table, type TableColumn } from "panel-frame-ui";
import type { Row } from "./api";
import { Link } from "./router";
import {
  formatValue,
  labelOf,
  resources,
  type FieldDef,
  type ResourceDef,
} from "./resources";
import type { Lookups } from "./queries";

export function Busy({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="app-page">
      <Skeleton style={{ height: "1.5rem", width: "40%" }} />
      <Skeleton style={{ height: "1.5rem" }} />
      <Skeleton style={{ height: "1.5rem" }} />
    </div>
  );
}

export function showValue(field: FieldDef, row: Row, lookups: Lookups): string {
  const value = row[field.name];
  if (field.kind === "ref" && field.ref && typeof value === "string") {
    return lookups[field.ref]?.get(value) ?? value;
  }
  return formatValue(value);
}

/** The rows of a resource as a panel-frame-ui Table, each row tagged `<path>-row-<id>`. */
export function RowsTable({
  def,
  rows,
  lookups,
  skip,
}: {
  def: ResourceDef;
  rows: Row[];
  lookups: Lookups;
  skip?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const fields = def.fields.filter((f) => f.name !== skip);
  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll<HTMLTableRowElement>("tbody > tr");
    if (!trs) return;
    trs.forEach((tr, i) => {
      const row = rows[i];
      if (row && !tr.classList.contains("pf-table-empty")) {
        tr.setAttribute("data-testid", `${def.path}-row-${row.id}`);
      } else {
        tr.removeAttribute("data-testid");
      }
    });
  });
  const columns: TableColumn<Row>[] = fields.map((field, index) => ({
    key: field.name,
    header: labelOf(field.name),
    align: field.kind === "int" ? "end" : "start",
    cell: (row: Row) => {
      const text = showValue(field, row, lookups);
      if (index === 0) return <Link to={`/${def.path}/${row.id}`}>{text || row.id}</Link>;
      return text;
    },
  }));
  return (
    <div ref={wrap} data-testid={`${def.path}-table`} className="app-table">
      <Table
        caption={resources[def.path].title}
        hideCaption
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        empty="No sign-ups yet."
      />
    </div>
  );
}
