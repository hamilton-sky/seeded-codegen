import { z } from "zod";

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

// Whole cents only: 12.345 is refused.
const wholeCents = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

const contractFields = z.object({
  supplierId: z.string().min(1, "is required"),
  title: z.string().trim().min(3).max(120),
  annualValue: z
    .number()
    .min(0)
    .max(10_000_000)
    .refine(wholeCents, "must have at most two decimal places"),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  noticeDays: z.number().int().min(0).max(365).default(60),
  renewalMonths: z.number().int().min(1).max(60).default(12),
  owner: z.email(),
  document: z.preprocess(blankToUndefined, z.string().min(1).optional()),
  notes: z.preprocess(blankToUndefined, z.string().max(5000).optional()),
});

// Create and update both use this: an update is checked as the whole merged row.
export const contractInput = contractFields.superRefine((v, ctx) => {
  if (v.endDate <= v.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "must be after the start date" });
  }
});

export type ContractInput = z.infer<typeof contractInput>;

export const contractStatuses = ["draft", "active", "terminated", "expired"] as const;

// Adds `days` to an ISO date (YYYY-MM-DD), in UTC.
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Adds whole months to an ISO date, clamping to the last day of the month.
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = (m - 1) + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// The last day notice can be given: the end date less the notice days.
export function noticeByOf(endDate: string, noticeDays: number): string {
  return addDays(endDate, -noticeDays);
}
