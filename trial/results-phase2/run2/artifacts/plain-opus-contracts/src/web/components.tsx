import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Alert, Skeleton, Table, type TableColumn } from "panel-frame-ui";
import { messageOf } from "./api.ts";

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label}>
      <Skeleton style={{ height: "1.5rem", marginBlock: "0.5rem" }} />
      <Skeleton style={{ height: "1.5rem", marginBlock: "0.5rem" }} />
      <Skeleton style={{ height: "1.5rem", marginBlock: "0.5rem" }} />
    </div>
  );
}

export function ErrorAlert({ testId, error }: { testId: string; error: unknown }) {
  if (!error) return null;
  return (
    <Alert tone="error" role="alert" data-testid={testId}>
      {messageOf(error)}
    </Alert>
  );
}

/** panel-frame-ui's Table, with `<path>-table` on the table and `<path>-row-<id>` on each body row. */
export function DataTable<Row extends { id: string }>({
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
    const body = wrap.current?.querySelector("tbody");
    if (!body) return;
    Array.from(body.rows).forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.dataset.testid = `${path}-row-${row.id}`;
    });
  });
  return (
    <div ref={wrap}>
      <Table data-testid={`${path}-table`} caption={caption} hideCaption columns={columns} rows={rows} rowKey={(r) => r.id} />
    </div>
  );
}

export function money(value: number): string {
  return String(value);
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className="app-actions">{children}</div>;
}
