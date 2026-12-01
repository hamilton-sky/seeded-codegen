import { useLayoutEffect, useRef } from "react";
import { Table, type TableColumn } from "panel-frame-ui";

/**
 * panel-frame-ui's Table, with `data-testid` on the table and on each body row
 * (`<path>-row-<id>`). Table takes no per-row props, so the row ids are set after render.
 */
export function RowTable<Row extends { id: string }>({
  path,
  caption,
  columns,
  rows,
}: {
  path: string;
  caption: string;
  columns: TableColumn<Row>[];
  rows: Row[];
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, index) => {
      const row = rows[index];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
      else tr.removeAttribute("data-testid");
    });
  });
  return (
    <div ref={wrap}>
      <Table data-testid={`${path}-table`} caption={caption} hideCaption columns={columns} rows={rows} rowKey={(row) => row.id} />
    </div>
  );
}
