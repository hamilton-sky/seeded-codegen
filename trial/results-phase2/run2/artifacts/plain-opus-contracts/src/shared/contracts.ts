import { z } from "zod";
import { isValidDate } from "./dates.ts";

export const contractStatuses = ["draft", "active", "terminated", "expired"] as const;
export type ContractStatus = (typeof contractStatuses)[number];

export const contractMoves = ["activate", "renew", "terminate", "expire"] as const;
export type ContractMove = (typeof contractMoves)[number];

const dateField = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .refine(isValidDate, { error: `${label} must be a date as YYYY-MM-DD` });

const wholeNumber = (label: string, min: number, max: number) =>
  z
    .number({ error: `${label} must be a whole number` })
    .int({ error: `${label} must be a whole number` })
    .min(min, { error: `${label} must be at least ${min}` })
    .max(max, { error: `${label} must be at most ${max}` });

const nullableOptional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? null : v), schema.nullable().optional());

export const contractFields = {
  supplierId: z.string({ error: "Supplier is required" }).min(1, { error: "Supplier is required" }),
  title: z
    .string({ error: "Title is required" })
    .trim()
    .min(3, { error: "Title must be at least 3 characters" })
    .max(120, { error: "Title must be at most 120 characters" }),
  annualValue: z
    .number({ error: "Annual value must be a number of euros" })
    .min(0, { error: "Annual value must be at least 0" })
    .max(10_000_000, { error: "Annual value must be at most 10000000" })
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
      error: "Annual value must be in whole cents",
    }),
  startDate: dateField("Start date"),
  endDate: dateField("End date"),
  noticeDays: wholeNumber("Notice days", 0, 365),
  renewalMonths: wholeNumber("Renewal months", 1, 60),
  owner: z
    .string({ error: "Owner is required" })
    .trim()
    .pipe(z.email({ error: "Owner must be an email address" })),
  document: nullableOptional(z.string({ error: "Document must be an upload id" }).min(1)),
  notes: nullableOptional(
    z.string({ error: "Notes must be text" }).max(5000, { error: "Notes must be at most 5000 characters" }),
  ),
};

const endAfterStart = (v: { startDate?: string; endDate?: string }, ctx: z.RefinementCtx) => {
  if (v.startDate && v.endDate && isValidDate(v.startDate) && isValidDate(v.endDate) && v.endDate <= v.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be after the start date" });
  }
};

export const contractCreateSchema = z
  .object({
    ...contractFields,
    noticeDays: contractFields.noticeDays.optional().default(60),
    renewalMonths: contractFields.renewalMonths.optional().default(12),
  })
  .superRefine(endAfterStart);

/** A change: any subset of the fields. The merged row is checked again with `contractCreateSchema`. */
export const contractUpdateSchema = z.object(contractFields).partial();

export type ContractInput = z.input<typeof contractCreateSchema>;

export type Contract = {
  id: string;
  supplierId: string;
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

const optionalDate = (label: string) => dateField(label).optional();
const optionalNumber = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return undefined;
      const n = Number(v);
      if (!/^-?\d+(\.\d+)?$/.test(v.trim()) || !Number.isFinite(n)) {
        ctx.addIssue({ code: "custom", message: `${label} must be a number` });
        return z.NEVER;
      }
      return n;
    });

/** The query of `GET /contracts`. */
export const contractQuerySchema = z.object({
  q: z.string().optional(),
  supplierId: z.string().optional(),
  status: z.enum(contractStatuses, { error: `Status must be one of ${contractStatuses.join(", ")}` }).optional(),
  "endDate.gte": optionalDate("End date from"),
  "endDate.lte": optionalDate("End date to"),
  "noticeBy.gte": optionalDate("Notice by from"),
  "noticeBy.lte": optionalDate("Notice by to"),
  "annualValue.gte": optionalNumber("Annual value from"),
  "annualValue.lte": optionalNumber("Annual value to"),
  limit: optionalNumber("Limit").refine(
    (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 500),
    { error: "Limit must be a whole number from 1 to 500" },
  ),
  offset: optionalNumber("Offset").refine((v) => v === undefined || (Number.isInteger(v) && v >= 0), {
    error: "Offset must be a whole number of at least 0",
  }),
});

export type ContractQuery = z.infer<typeof contractQuerySchema>;

/** Turns zod issues into `{ field: message }`, the first message per field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : "_";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}
