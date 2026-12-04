// The numbers the overview shows, from the rows the lists already load. No React here, so node --test can run it.
// Copied as is into every --ui app (src/web/runtime/dashboard.ts).
import type { AggregateConfig, Row } from "./config.ts";

/** How many latest rows of a resource the overview lists. */
export const LATEST_ROWS = 5;

/** The total of one aggregate over every row: counts and sums add up, min and max are the least and the most, avg is the mean of the rows that have one. */
export function aggregateTotal(rows: Row[], agg: AggregateConfig): number | null {
  const values = rows.map((r) => r[agg.name]).filter((v): v is number => typeof v === "number");
  if (agg.op === "count" || agg.op === "sum") return values.reduce((a, b) => a + b, 0);
  if (values.length === 0) return null;
  if (agg.op === "min") return Math.min(...values);
  if (agg.op === "max") return Math.max(...values);
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** The rows per state value, in the state field's order (a state with no row counts 0). */
export function countsByState(rows: Row[], field: string, values: string[]): { value: string; count: number }[] {
  return values.map((value) => ({ value, count: rows.filter((r) => r[field] === value).length }));
}
