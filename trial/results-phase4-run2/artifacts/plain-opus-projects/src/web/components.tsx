import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, ConfirmDialog, Skeleton } from "panel-frame-ui";
import type { z } from "zod";
import { errorMessage } from "./api.ts";

/** Turns a JSON field name into its label: `projectId` → `Project id`, `dueDate` → `Due date`. */
export function fieldLabel(name: string): string {
  const words = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase().replace(/\s+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="app-loading" aria-busy="true" aria-label={label} role="status">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string | null }) {
  if (!message) return null;
  return (
    <Alert tone="error" data-testid={testId}>
      {message}
    </Alert>
  );
}

export type Column<Row> = { key: string; header: string; cell: (row: Row) => ReactNode };

/** A panel-frame-ui styled table whose rows carry `<path>-row-<id>`. */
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
              <th key={column.key} scope="col" data-align="start">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((column) => (
                <td key={column.key} data-align="start">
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

/** Loads data for a page; `reload` fetches again. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ data: null, error: null, loading: true });
    load().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (error: unknown) => live && setState({ data: null, error: errorMessage(error), loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, setData: (data: T) => setState({ data, error: null, loading: false }), reload: () => setTick((t) => t + 1) };
}

/** Checks values with a shared zod schema; returns the parsed data or one message per field. */
export function validate<S extends z.ZodType>(
  schema: S,
  values: unknown,
): { data: z.infer<S>; errors: null } | { data: null; errors: Record<string, string> } {
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data, errors: null };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "_form");
    errors[key] ??= issue.message;
  }
  return { data: null, errors };
}

/** panel-frame-ui's ConfirmDialog, with `<path>-confirm-delete` set on its confirm button. */
export function DeleteDialog({
  path,
  open,
  onOpenChange,
  onConfirm,
  busy,
  title,
}: {
  path: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  busy: boolean;
  title: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const dialog = ref.current?.nextElementSibling;
    const buttons = dialog?.querySelectorAll<HTMLButtonElement>(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", `${path}-confirm-delete`);
  });
  return (
    <>
      <span ref={ref} hidden />
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmDisabled={busy}
        onConfirm={onConfirm}
      />
    </>
  );
}
