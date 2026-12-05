import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Alert, Pagination, Skeleton, Table, type TableColumn } from "panel-frame-ui";

export function Busy() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <Skeleton style={{ height: "2rem", marginBlockEnd: "0.5rem" }} />
      <Skeleton style={{ height: "2rem", marginBlockEnd: "0.5rem" }} />
      <Skeleton style={{ height: "2rem" }} />
    </div>
  );
}

export function ErrorAlert({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Alert tone="error" data-testid={testId} role="alert">
      {children}
    </Alert>
  );
}

/**
 * panel-frame-ui's Table, inside an element carrying `<path>-table`, with each body row
 * tagged `<path>-row-<id>` once rendered (the Table takes no per-row attributes).
 */
export function DataTable<Row extends { id: string }>({
  path,
  caption,
  columns,
  rows,
  empty,
}: {
  path: string;
  caption: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  empty?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody > tr") ?? [];
    trs.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
      else tr.removeAttribute("data-testid");
    });
  });
  return (
    <div ref={ref} data-testid={`${path}-table`}>
      <Table caption={caption} hideCaption columns={columns} rows={rows} rowKey={(r) => r.id} empty={empty} />
    </div>
  );
}

export function ListPagination({
  testId,
  page,
  pageCount,
  onPageChange,
}: {
  testId: string;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div data-testid={testId} className="app-section">
      <Pagination page={page} pageCount={Math.max(1, pageCount)} onPageChange={onPageChange} />
    </div>
  );
}
