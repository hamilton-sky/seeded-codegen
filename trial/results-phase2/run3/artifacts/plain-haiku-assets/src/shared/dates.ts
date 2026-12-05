import { z } from "zod";

// A calendar date as YYYY-MM-DD. Shared by the server and the UI.
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date as YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "must be a real date");

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
