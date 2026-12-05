import { z } from "zod";

export const DEPARTMENTS = ["engineering", "sales", "finance", "operations"] as const;
export const LAPTOP_STATUSES = ["in-stock", "assigned", "repair", "retired"] as const;

function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A calendar date written YYYY-MM-DD. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date as YYYY-MM-DD")
  .refine(isRealDate, "must be a real date as YYYY-MM-DD");

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
