import type { EXPENSE_STATUSES } from '../../shared/expense.ts';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/** The first message per field name, from a zod error. */
export function fieldErrors(error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (key === undefined) continue;
    const name = String(key);
    if (!(name in out)) out[name] = issue.message;
  }
  return out;
}

export function invalid(message: string | undefined): true | undefined {
  return message ? true : undefined;
}

/** A YYYY-MM-DD day plus n days, or the input unchanged when it is not a day. */
export function addDays(day: string, n: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** The list href with some query parameters set (string) or removed (null). */
export function withParams(base: string, params: URLSearchParams, changes: Record<string, string | null>): string {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === '') next.delete(key);
    else next.set(key, value);
  }
  const qs = next.toString();
  return qs ? `${base}?${qs}` : base;
}

export const STATUS_LABEL: Record<(typeof EXPENSE_STATUSES)[number], string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  paid: 'Paid',
};
