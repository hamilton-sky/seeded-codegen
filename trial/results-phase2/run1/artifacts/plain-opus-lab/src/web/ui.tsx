import { Alert, Skeleton, Table, type TableColumn } from "panel-frame-ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/** `fullName` -> `Full name`, the label rule every page uses. */
export function fieldLabel(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function Loading() {
  return (
    <div aria-busy="true" className="app-stack">
      <Skeleton style={{ height: 28 }} />
      <Skeleton style={{ height: 120 }} />
    </div>
  );
}

export function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert tone="error" role="alert" data-testid={`${path}-alert`}>
      {message}
    </Alert>
  );
}

/** panel-frame-ui's Table, with `<path>-table` around it and `<path>-row-<id>` on each row. */
export function DataTable<Row extends { id: string }>({
  path,
  columns,
  rows,
  caption,
  empty,
}: {
  path: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  caption: string;
  empty?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody > tr") ?? [];
    trs.forEach((tr, index) => {
      const row = rows[index];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
      else tr.removeAttribute("data-testid");
    });
  });
  return (
    <div ref={ref} data-testid={`${path}-table`}>
      <Table
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        caption={caption}
        hideCaption
        empty={empty}
      />
    </div>
  );
}
