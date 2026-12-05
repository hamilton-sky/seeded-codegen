import { z } from "zod";
import { hasAtMostTwoDecimals, isRealDate, todayIso } from "./money.ts";

export const CATEGORIES = ["travel", "meals", "lodging", "equipment", "other"] as const;
export const STATUSES = ["draft", "submitted", "approved", "rejected", "paid"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Status = (typeof STATUSES)[number];

// Expenses above this amount (euros) cannot be sent in without a receipt.
export const RECEIPT_THRESHOLD_EUROS = 25;

export const expenseFields = {
  costCentreId: z.string({ error: "Choose a cost centre" }).min(1, "Choose a cost centre"),
  description: z
    .string({ error: "Description is required" })
    .min(3, "Description must be 3 to 120 characters")
    .max(120, "Description must be 3 to 120 characters"),
  category: z.enum(CATEGORIES, { error: "Choose a category" }),
  amount: z
    .number({ error: "Amount must be a number of euros" })
    .gt(0, "Amount must be more than 0")
    .max(5000, "Amount can be at most 5000 euros")
    .refine(hasAtMostTwoDecimals, "Amount can have at most two decimals"),
  spentOn: z
    .string({ error: "Choose the day the money was spent" })
    .refine(isRealDate, "Spent on must be a real day as YYYY-MM-DD")
    .refine((day) => day <= todayIso(), "Spent on cannot be in the future"),
  notes: z.string({ error: "Notes must be text" }).max(2000, "Notes can be at most 2000 characters").nullish(),
  receipt: z.string({ error: "Receipt must be a file id" }).nullish(),
};

export const expenseInput = z.object(expenseFields);
export const expensePatch = z.object(expenseFields).partial();

const euroFilter = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, "Amount filters must be amounts in euros")
  .transform(Number)
  .optional();

const dayFilter = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Day filters must be YYYY-MM-DD")
  .refine(isRealDate, "Not a real day")
  .optional();

const wholeNumber = (name: string, min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, `${name} must be a whole number`)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `${name} must be between ${min} and ${max}`);

export const expenseQuery = z.object({
  status: z.enum(STATUSES, { error: "Unknown status" }).optional(),
  category: z.enum(CATEGORIES, { error: "Unknown category" }).optional(),
  costCentreId: z.string().optional(),
  claimantId: z.string().optional(),
  "amount.gte": euroFilter,
  "amount.lte": euroFilter,
  "spentOn.gte": dayFilter,
  "spentOn.lt": dayFilter,
  limit: wholeNumber("limit", 1, 1000).default(20),
  offset: wholeNumber("offset", 0, Number.MAX_SAFE_INTEGER).default(0),
});

export type ExpenseQuery = z.infer<typeof expenseQuery>;
