import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Badge, Button, ConfirmDialog, DescriptionList, Skeleton, Table, type TableColumn } from "panel-frame-ui";
import { labelOf } from "../shared/errors.ts";
import { errorText } from "./api.ts";
import { Link, navigate } from "./router.tsx";

export { labelOf };

/** Something with aria-busy while a page waits for the server. */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="app-loading" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="app-skeleton-row" />
      ))}
    </div>
  );
}

export function ErrorAlert({ testid, error }: { testid: string; error: unknown }) {
  if (!error) return null;
  return (
    <Alert tone="error" data-testid={testid} role="alert">
      {errorText(error)}
    </Alert>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "open" || status === "confirmed" ? "success" : status === "cancelled" ? "danger" : "neutral";
  return <Badge tone={tone}>{status}</Badge>;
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

/** A table with one testid per row; the first column links to the row's page. */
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
  const ref = useRef<HTMLDivElement>(null);
  const [first, ...rest] = columns;
  const linked: TableColumn<Row>[] = first
    ? [
        {
          ...first,
          cell: (row: Row) => (
            <Link to={`/${path}/${row.id}`} className="app-row-link">
              {first.cell ? first.cell(row) : String((row as Record<string, unknown>)[first.key] ?? "")}
            </Link>
          ),
        },
        ...rest,
      ]
    : [];
  // Table renders <tr>s without our ids; tag each body row with its testid after render.
  useEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody tr");
    trs?.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
    });
  });
  return (
    <div ref={ref} data-testid={`${path}-table`} className="app-table">
      <Table caption={caption} hideCaption columns={linked} rows={rows} rowKey={(r) => r.id} />
    </div>
  );
}

export function Detail({ path, items }: { path: string; items: { label: string; value: ReactNode }[] }) {
  return <DescriptionList data-testid={`${path}-detail`} items={items} />;
}

/** The Delete button and its confirm dialog. */
export function DeleteButton({
  path,
  what,
  onDelete,
}: {
  path: string;
  what: string;
  onDelete: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${what}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={busy}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
        onConfirm={async () => {
          setBusy(true);
          try {
            await onDelete();
          } finally {
            setBusy(false);
            setOpen(false);
          }
        }}
      />
    </>
  );
}

export function NewButton({ path }: { path: string }) {
  return (
    <Button data-testid={`${path}-new`} onClick={() => navigate(`/${path}/new`)}>
      New
    </Button>
  );
}

/** Keeps number text as typed; turns it into a number only when it looks like one. */
export function numberOrText(value: string | undefined): unknown {
  const v = (value ?? "").trim();
  if (v === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
