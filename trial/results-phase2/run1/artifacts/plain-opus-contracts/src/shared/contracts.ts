import { z } from "zod";
import { isRealDate } from "./dates.ts";
import { numberField, requiredText } from "./validation.ts";

export const CONTRACT_STATUSES = ["draft", "active", "terminated", "expired"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_MOVES = ["activate", "renew", "terminate", "expire"] as const;
export type ContractMove = (typeof CONTRACT_MOVES)[number];

export const MAX_ANNUAL_VALUE = 10_000_000;

/** True when a euro amount has no fraction of a cent. */
export function isWholeCents(value: number): boolean {
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

function dateField(label: string) {
  return requiredText(label).refine(isRealDate, `${label} must be a date as YYYY-MM-DD`);
}

const contractFields = {
  supplierId: requiredText("Supplier").min(1, "Supplier is required"),
  title: requiredText("Title")
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title must be at most 120 characters"),
  annualValue: numberField("Annual value")
    .min(0, "Annual value must be at least 0")
    .max(MAX_ANNUAL_VALUE, "Annual value must be at most 10000000")
    .refine(isWholeCents, "Annual value must be in whole cents"),
  startDate: dateField("Start date"),
  endDate: dateField("End date"),
  noticeDays: numberField("Notice days")
    .int("Notice days must be a whole number")
    .min(0, "Notice days must be at least 0")
    .max(365, "Notice days must be at most 365"),
  renewalMonths: numberField("Renewal months")
    .int("Renewal months must be a whole number")
    .min(1, "Renewal months must be at least 1")
    .max(60, "Renewal months must be at most 60"),
  owner: z.email({
    error: (iss) => (iss.input === undefined || iss.input === null ? "Owner is required" : "Owner must be an email address"),
  }),
  document: z.string({ error: "Document must be a file id" }).min(1, "Document must be a file id").nullable().optional(),
  notes: z.string({ error: "Notes must be text" }).max(5000, "Notes must be at most 5000 characters").nullable().optional(),
};

export const END_AFTER_START = "End date must be after the start date";

export const contractCreateSchema = z
  .object({
    ...contractFields,
    noticeDays: contractFields.noticeDays.default(60),
    renewalMonths: contractFields.renewalMonths.default(12),
  })
  .refine((c) => c.endDate > c.startDate, { path: ["endDate"], message: END_AFTER_START });

export const contractUpdateSchema = z.object(contractFields).partial();

export type ContractInput = z.infer<typeof contractCreateSchema>;
export type ContractPatch = z.infer<typeof contractUpdateSchema>;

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

/** The query parameters `GET /contracts` takes. */
const optionalDate = (label: string) =>
  z.string().refine(isRealDate, `${label} must be a date as YYYY-MM-DD`).optional();
const optionalNumber = (label: string) =>
  z
    .string()
    .regex(/^-?\d+(\.\d+)?$/, `${label} must be a number`)
    .transform(Number)
    .optional();

export const contractQuerySchema = z.object({
  q: z.string().optional(),
  supplierId: z.string().optional(),
  status: z.enum(CONTRACT_STATUSES, { error: `Status must be one of ${CONTRACT_STATUSES.join(", ")}` }).optional(),
  "endDate.gte": optionalDate("End date from"),
  "endDate.lte": optionalDate("End date to"),
  "noticeBy.gte": optionalDate("Notice by from"),
  "noticeBy.lte": optionalDate("Notice by to"),
  "annualValue.gte": optionalNumber("Annual value from"),
  "annualValue.lte": optionalNumber("Annual value to"),
  limit: z
    .string()
    .regex(/^\d+$/, "Limit must be a whole number")
    .transform(Number)
    .refine((n) => n >= 1 && n <= 1000, "Limit must be between 1 and 1000")
    .optional(),
  offset: z.string().regex(/^\d+$/, "Offset must be a whole number").transform(Number).optional(),
});
