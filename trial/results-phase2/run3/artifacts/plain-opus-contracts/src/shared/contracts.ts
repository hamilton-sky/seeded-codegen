import { z } from "zod";
import { blankToNull, requiredNumber, requiredText } from "./common.ts";
import { isIsoDate } from "./dates.ts";

export const contractStatuses = ["draft", "active", "terminated", "expired"] as const;
export type ContractStatus = (typeof contractStatuses)[number];

export const contractMoves = ["activate", "renew", "terminate", "expire"] as const;
export type ContractMove = (typeof contractMoves)[number];

export const MAX_ANNUAL_VALUE = 10_000_000;

/** True when a euro amount has no fraction of a cent. */
export function isWholeCents(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

const isoDate = (label: string) =>
  requiredText(label).refine(isIsoDate, `${label} must be a date written YYYY-MM-DD`);

const fields = {
  supplierId: requiredText("Supplier").trim().min(1, "Supplier is required"),
  title: requiredText("Title")
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title must be at most 120 characters"),
  annualValue: requiredNumber("Annual value")
    .min(0, "Annual value must be 0 or more")
    .max(MAX_ANNUAL_VALUE, "Annual value must be at most 10000000")
    .refine(isWholeCents, "Annual value must be in whole cents"),
  startDate: isoDate("Start date"),
  endDate: isoDate("End date"),
  noticeDays: requiredNumber("Notice days")
    .int("Notice days must be a whole number")
    .min(0, "Notice days must be 0 or more")
    .max(365, "Notice days must be at most 365"),
  renewalMonths: requiredNumber("Renewal months")
    .int("Renewal months must be a whole number")
    .min(1, "Renewal months must be at least 1")
    .max(60, "Renewal months must be at most 60"),
  owner: z.email({
    error: (issue) => (issue.input === undefined || issue.input === null ? "Owner is required" : "Owner must be an email address"),
  }),
  document: z.preprocess(blankToNull, requiredText("Document").nullish()),
  notes: z.preprocess(blankToNull, requiredText("Notes").max(5000, "Notes must be at most 5000 characters").nullish()),
};

export const END_AFTER_START = "End date must be after the start date";

export const contractCreateSchema = z
  .object({
    ...fields,
    noticeDays: fields.noticeDays.default(60),
    renewalMonths: fields.renewalMonths.default(12),
  })
  .superRefine((value, ctx) => {
    if (value.endDate <= value.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: END_AFTER_START });
    }
  });

export const contractUpdateSchema = z.object({
  supplierId: fields.supplierId.optional(),
  title: fields.title.optional(),
  annualValue: fields.annualValue.optional(),
  startDate: fields.startDate.optional(),
  endDate: fields.endDate.optional(),
  noticeDays: fields.noticeDays.optional(),
  renewalMonths: fields.renewalMonths.optional(),
  owner: fields.owner.optional(),
  document: fields.document,
  notes: fields.notes,
});

export type ContractCreate = z.infer<typeof contractCreateSchema>;
export type ContractUpdate = z.infer<typeof contractUpdateSchema>;

export type Contract = {
  id: string;
  supplierId: string;
  supplierName: string;
  title: string;
  annualValue: number;
  startDate: string;
  endDate: string;
  noticeDays: number;
  renewalMonths: number;
  owner: string;
  document: string | null;
  notes: string | null;
  reference: string;
  noticeBy: string;
  status: ContractStatus;
};

export type ContractPage = { items: Contract[]; total: number };

/** The list's query parameters, all optional. */
export const contractFilterKeys = [
  "q",
  "supplierId",
  "status",
  "endDate.gte",
  "endDate.lte",
  "noticeBy.gte",
  "noticeBy.lte",
  "annualValue.gte",
  "annualValue.lte",
] as const;
export type ContractFilterKey = (typeof contractFilterKeys)[number];

const optionalDate = (label: string) => isoDate(label).optional();
const optionalAmount = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/, `${label} must be a number`)
    .transform(Number)
    .optional();
const optionalCount = (label: string, def: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, `${label} must be a whole number`)
    .transform(Number)
    .refine((n) => n <= max, `${label} must be at most ${max}`)
    .optional()
    .transform((n) => n ?? def);

export const contractQuerySchema = z.object({
  q: z.string().optional(),
  supplierId: z.string().optional(),
  status: z.enum(contractStatuses, { error: `Status must be one of ${contractStatuses.join(", ")}` }).optional(),
  "endDate.gte": optionalDate("End date from"),
  "endDate.lte": optionalDate("End date to"),
  "noticeBy.gte": optionalDate("Notice by from"),
  "noticeBy.lte": optionalDate("Notice by to"),
  "annualValue.gte": optionalAmount("Annual value from"),
  "annualValue.lte": optionalAmount("Annual value to"),
  limit: optionalCount("Limit", 10, 1000),
  offset: optionalCount("Offset", 0, Number.MAX_SAFE_INTEGER),
});
