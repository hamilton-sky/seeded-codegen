import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ConfirmDialog, Skeleton, Table, type TableColumn } from "panel-frame-ui";
import type { ZodType } from "zod";

/** Turns a JSON field name into its label: `authorId` → `Author id`, `fullName` → `Full name`. */
export function fieldLabel(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function showValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="app-loading" aria-busy="true" aria-label={label}>
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

/** panel-frame-ui's Table, with `data-testid` set on the table and on each body row. */
export function DataTable<T extends { id: string }>({
  testid,
  columns,
  rows,
  caption,
}: {
  testid: string;
  columns: TableColumn<T>[];
  rows: T[];
  caption: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, index) => {
      const row = rows[index];
      if (row) tr.setAttribute("data-testid", `${testid}-row-${row.id}`);
    });
  });
  return (
    <div ref={wrap}>
      <Table data-testid={`${testid}-table`} caption={caption} hideCaption columns={columns} rows={rows} rowKey={(row) => row.id} />
    </div>
  );
}

/** panel-frame-ui's ConfirmDialog, with `data-testid` set on its confirm button after render. */
export function DeleteDialog({
  testid,
  open,
  onOpenChange,
  title,
  description,
  busy,
  onConfirm,
}: {
  testid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  busy: boolean;
  onConfirm: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons = wrap.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", `${testid}-confirm-delete`);
  });
  return (
    <div ref={wrap}>
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description={description}
        confirmLabel="Delete"
        confirmDisabled={busy}
        onConfirm={onConfirm}
      />
    </div>
  );
}

/** Checks form values with a shared zod schema; returns the parsed data or one message per field. */
export function validate<T>(
  schema: ZodType<T>,
  values: unknown,
): { ok: true; data: T } | { ok: false; fieldErrors: Record<string, string>; formError?: string } {
  const result = schema.safeParse(values);
  if (result.success) return { ok: true, data: result.data };
  const fieldErrors: Record<string, string> = {};
  let formError: string | undefined;
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string") fieldErrors[key] ??= issue.message;
    else formError ??= issue.message;
  }
  return { ok: false, fieldErrors, formError };
}
