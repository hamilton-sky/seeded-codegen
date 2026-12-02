import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, ConfirmDialog, EmptyState, Skeleton } from "panel-frame-ui";
import { api, errorMessage } from "./api.ts";
import { Link, useNavigate } from "./router.tsx";

export type Column<Row> = { header: string; cell: (row: Row) => ReactNode; align?: "start" | "end" };

/** A pf-table whose rows carry `<path>-row-<id>`. */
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
    <div className="pf-table-wrap" data-testid={`${path}-table`}>
      <table className="pf-table">
        <caption className="pf-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.header} scope="col" data-align={column.align ?? "start"}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((column) => (
                <td key={column.header} data-align={column.align ?? "start"}>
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

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="app-loading">
      <Skeleton className="app-skeleton" />
      <Skeleton className="app-skeleton" />
      <Skeleton className="app-skeleton" />
    </div>
  );
}

export function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert tone="error" data-testid={`${path}-alert`} role="alert">
      {message}
    </Alert>
  );
}

export function Empty({ path, title, action }: { path: string; title: string; action?: ReactNode }) {
  return (
    <div data-testid={`${path}-empty`}>
      <EmptyState title={title} action={action} />
    </div>
  );
}

export function ButtonLink({
  to,
  children,
  testId,
  variant = "secondary",
}: {
  to: string;
  children: ReactNode;
  testId?: string;
  variant?: "primary" | "secondary";
}) {
  const navigate = useNavigate();
  return (
    <Button type="button" variant={variant} data-testid={testId} onClick={() => navigate(to)}>
      {children}
    </Button>
  );
}

export { Link };

/** Loads a resource; `reload` fetches again. */
export function useResource<T>(url: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setState({ loading: true });
    api<T>("GET", url)
      .then((data) => alive && setState({ data, loading: false }))
      .catch((error: unknown) => alive && setState({ error: errorMessage(error), loading: false }));
    return () => {
      alive = false;
    };
  }, [url, version]);
  return {
    ...state,
    setData: (data: T) => setState({ data, loading: false }),
    reload: () => setVersion((v) => v + 1),
  };
}

/** The Delete button, its confirm dialog, and the request. */
export function DeleteControl({
  path,
  url,
  title,
  after,
  onError,
}: {
  path: string;
  url: string;
  title: string;
  after: string;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const buttons = wrapRef.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    if (confirm) confirm.setAttribute("data-testid", `${path}-confirm-delete`);
  });

  async function confirm() {
    setBusy(true);
    try {
      await api("DELETE", url);
      setOpen(false);
      navigate(after);
    } catch (error) {
      setOpen(false);
      onError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={wrapRef} className="app-inline">
      <Button type="button" variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description="This cannot be undone."
        confirmLabel="Delete"
        confirmDisabled={busy}
        onConfirm={confirm}
      />
    </div>
  );
}

/** Text as typed in a number field: empty is undefined, a plain number becomes a number, else stays text. */
export function numberInput(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}
