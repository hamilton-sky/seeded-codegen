import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, ConfirmDialog } from "panel-frame-ui";

export type Column<T> = { header: string; cell: (row: T) => ReactNode };

/** A pf-styled table that carries the data-testids the UI contract needs. */
export function DataTable<T extends { id: string }>({
  path,
  caption,
  columns,
  rows,
}: {
  path: string;
  caption: string;
  columns: Column<T>[];
  rows: T[];
}) {
  return (
    <div className="pf-table-wrap" data-testid={`${path}-table`}>
      <table className="pf-table">
        <caption className="pf-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" data-align="start">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((c) => (
                <td key={c.header} data-align="start">
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert tone="error" data-testid={`${path}-alert`}>
      {message}
    </Alert>
  );
}

/** Delete button plus a confirm dialog whose confirm button carries `<path>-confirm-delete`. */
export function DeleteControl({ path, title, onConfirm }: { path: string; title: string; onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const buttons = wrap.current?.querySelectorAll<HTMLButtonElement>(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", `${path}-confirm-delete`);
  });

  return (
    <span ref={wrap}>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description="This cannot be undone."
        confirmLabel="Delete"
        confirmDisabled={busy}
        onConfirm={async () => {
          setBusy(true);
          setOpen(false);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
          }
        }}
      />
    </span>
  );
}
