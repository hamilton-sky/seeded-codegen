import { Alert, Skeleton } from "panel-frame-ui";
import type { ReactNode } from "react";
import { z } from "zod";
import { fieldErrors } from "../shared/common.ts";

/** `fullName` → `Full name`. */
export function labelOf(field: string): string {
  const words = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="app-stack">
      <Skeleton style={{ height: "2rem" }} />
      <Skeleton style={{ height: "8rem" }} />
    </div>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <Alert tone="error" data-testid={testId} role="alert">
      {message}
    </Alert>
  );
}

export type Column<Row> = { key: string; header: string; cell?: (row: Row) => ReactNode; align?: "start" | "end" };

/** panel-frame-ui's table markup, with a data-testid on every row. */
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
            {columns.map((c) => (
              <th key={c.key} scope="col" data-align={c.align ?? "start"}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((c) => (
                <td key={c.key} data-align={c.align ?? "start"}>
                  {c.cell ? c.cell(row) : show((row as Record<string, unknown>)[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Validates a form's values with a shared schema: the parsed value, or each field's message. */
export function check<S extends z.ZodType>(
  schema: S,
  values: unknown,
): { ok: true; data: z.output<S> } | { ok: false; fields: Record<string, string> } {
  const result = schema.safeParse(values);
  return result.success ? { ok: true, data: result.data } : { ok: false, fields: fieldErrors(result.error) };
}

/** Text typed into a number box: a number when it reads as one, else the text so the check reports it. */
export function numberFrom(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
}
