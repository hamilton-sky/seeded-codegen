import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Badge, Button, ConfirmDialog, EmptyState, Skeleton } from "panel-frame-ui";
import type { BookingStatus } from "../shared/bookings.ts";

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="app-loading" aria-busy="true" aria-label={label} role="status">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

export function ErrorAlert({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Alert tone="error" data-testid={testId}>
      {children}
    </Alert>
  );
}

export function Empty({ testId, title, description }: { testId: string; title: string; description?: ReactNode }) {
  return (
    <div data-testid={testId}>
      <EmptyState title={title} description={description} />
    </div>
  );
}

export type Column<Row> = { header: string; cell: (row: Row) => ReactNode };

/** A panel-frame-ui styled table whose rows carry `<path>-row-<id>` test ids. */
export function DataTable<Row extends { id: string }>({
  path,
  caption,
  columns,
  rows,
}: {
  path: string;
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
}) {
  return (
    <div className="pf-table-wrap">
      <table className="pf-table" data-testid={`${path}-table`}>
        <caption className="pf-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.header} scope="col" data-align="start">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((column) => (
                <td key={column.header} data-align="start">
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StatusBadge({ status }: { status: BookingStatus }) {
  return <Badge tone={status === "active" ? "success" : "neutral"}>{status}</Badge>;
}

/** A Delete button that opens a confirm dialog whose Delete button carries `<path>-confirm-delete`. */
export function DeleteButton({ path, title, onConfirm }: { path: string; title: string; onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const buttons = wrapRef.current?.querySelectorAll<HTMLButtonElement>(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", `${path}-confirm-delete`);
  });

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef}>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmDisabled={busy}
        onConfirm={confirm}
      />
    </div>
  );
}
