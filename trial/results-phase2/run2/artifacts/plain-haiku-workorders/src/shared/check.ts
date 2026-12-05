import type { z } from "zod";

export interface Issue {
  field: string;
  message: string;
}

export type Checked<T> = { ok: true; data: T } | { ok: false; issues: Issue[] };

// Runs a zod schema and returns either the parsed value or the problems, one per field.
export function check<S extends z.ZodType>(schema: S, value: unknown): Checked<z.output<S>> {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data as z.output<S> };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      field: String(issue.path[0] ?? ""),
      message: issue.message,
    })),
  };
}
