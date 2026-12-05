import { z } from "zod";

export const titleSchema = z
  .string({ error: "Title is required" })
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(5, { error: "Title must be 5 to 120 characters" })
      .max(120, { error: "Title must be 5 to 120 characters" }),
  );

// A date and time, answered and stored as UTC ISO text.
export const isoTime = z
  .string({ error: "Must be a date and time" })
  .refine((s) => !Number.isNaN(Date.parse(s)), { error: "Must be a date and time" })
  .transform((s) => new Date(s).toISOString());
