import { z } from "zod";
import { isIsoDate } from "./dates.ts";
import { MAX_ANNUAL_EUROS, isWholeCents } from "./money.ts";

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export const CONTRACT_STATUSES = ["draft", "active", "terminated", "expired"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const contractFormSchema = z.object({
  supplierId: z.string().min(1, "Supplier is required"),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title must be at most 120 characters"),
  annualValue: z
    .number()
    .min(0, "Annual value cannot be negative")
    .max(MAX_ANNUAL_EUROS, "Annual value must be at most 10000000")
    .refine(isWholeCents, "Annual value must be in whole cents"),
  startDate: z.string().refine(isIsoDate, "Start date must be a date like 2026-01-31"),
  endDate: z.string().refine(isIsoDate, "End date must be a date like 2026-12-31"),
  noticeDays: z
    .number()
    .int("Notice days must be a whole number")
    .min(0, "Notice days must be 0 to 365")
    .max(365, "Notice days must be 0 to 365")
    .nullish(),
  renewalMonths: z
    .number()
    .int("Renewal months must be a whole number")
    .min(1, "Renewal months must be 1 to 60")
    .max(60, "Renewal months must be 1 to 60")
    .nullish(),
  owner: z
    .string()
    .trim()
    .refine(isEmail, "Owner must be an email address"),
  document: z.string().min(1, "Document must be an uploaded file").nullish(),
  notes: z.string().max(5000, "Notes must be at most 5000 characters").nullish(),
});

export const contractPatchSchema = contractFormSchema.partial();

export type ContractInput = z.infer<typeof contractFormSchema>;

// Cross-field rule: checked after the per-field schema has passed.
export function contractDateFields(input: { startDate: string; endDate: string }): Record<string, string> {
  return input.endDate > input.startDate ? {} : { endDate: "End date must be after the start date" };
}
