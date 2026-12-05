import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Badge, Button, ConfirmDialog, DescriptionList, EmptyState, Skeleton } from "panel-frame-ui";
import { Link } from "./lib/router.tsx";

/** `fullName` -> `Full name`. */
export function label(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

/** Shown while a page waits for its data. */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="app-loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="app-skeleton" />
      ))}
    </div>
  );
}

export function PageAlert({ testId, message }: { testId: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <Alert tone="error" role="alert" data-testid={testId}>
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
            {columns.map((c) => (
              <th key={c.key} scope="col" data-align="start">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((c) => (
                <td key={c.key} data-align="start">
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

export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="app-row-link">
      {children}
    </Link>
  );
}

export function Empty({ testId, title, description, action }: { testId: string; title: string; description?: string; action?: ReactNode }) {
  return (
    <div data-testid={testId}>
      <EmptyState title={title} description={description} action={action} />
    </div>
  );
}

export function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <span className="app-chips">
      {items.map((t, i) => (
        <Badge key={i} tone="accent">
          {t}
        </Badge>
      ))}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "open" || status === "confirmed" ? "success" : "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}

export function Detail({ testId, items }: { testId: string; items: { label: string; value: ReactNode }[] }) {
  return <DescriptionList data-testid={testId} items={items} className="app-detail" />;
}

/** The Delete button and its confirm dialog. */
export function DeleteControl({ path, what, onConfirm, busy }: { path: string; what: string; onConfirm: () => Promise<unknown>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete this ${what}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={busy}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
        onConfirm={() => {
          void onConfirm().finally(() => setOpen(false));
        }}
      />
    </>
  );
}

/** Sets a data-testid on an element a library renders without one. */
export function useTestIdOn(selector: string, testId: string) {
  const ref = useRef<MutationObserver | null>(null);
  useEffect(() => {
    const apply = () => {
      document.querySelectorAll(selector).forEach((el) => {
        if (el.getAttribute("data-testid") !== testId) el.setAttribute("data-testid", testId);
      });
    };
    apply();
    ref.current = new MutationObserver(apply);
    ref.current.observe(document.body, { childList: true, subtree: true });
    return () => ref.current?.disconnect();
  }, [selector, testId]);
}
