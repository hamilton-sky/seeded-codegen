import { z } from "zod";
import { isValidIsoDate, moneySchema, todayIso } from "./money.ts";

export const CATEGORIES = ["travel", "meals", "lodging", "equipment", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const STATUSES = ["draft", "submitted", "approved", "rejected", "paid"] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ["submit", "approve", "reject", "reopen", "pay"] as const;
export type Move = (typeof MOVES)[number];

/** Which status a move starts from and where it leads. */
export const MOVE_RULES: Record<Move, { from: Status; to: Status }> = {
  submit: { from: "draft", to: "submitted" },
  approve: { from: "submitted", to: "approved" },
  reject: { from: "submitted", to: "rejected" },
  reopen: { from: "rejected", to: "draft" },
  pay: { from: "approved", to: "paid" },
};

export const RECEIPT_REQUIRED_ABOVE = 25;
export const MAX_AMOUNT = 5000;

export const expenseFields = {
  costCentreId: z.string({ error: "Cost centre is required" }).min(1, { error: "Cost centre is required" }),
  description: z
    .string({ error: "Description is required" })
    .refine((s) => s.trim().length >= 3, { error: "Description must be at least 3 characters" })
    .refine((s) => s.length <= 120, { error: "Description must be at most 120 characters" }),
  category: z.enum(CATEGORIES, { error: `Category must be one of ${CATEGORIES.join(", ")}` }),
  amount: moneySchema("Amount", { min: 0, minExclusive: true, max: MAX_AMOUNT }),
  spentOn: z
    .string({ error: "Spent on is required" })
    .refine(isValidIsoDate, { error: "Spent on must be a day written YYYY-MM-DD" })
    .refine((s) => !isValidIsoDate(s) || s <= todayIso(), { error: "Spent on cannot be a day in the future" }),
  notes: z.string({ error: "Notes must be text" }).max(2000, { error: "Notes must be at most 2000 characters" }).nullable().optional(),
  receipt: z.string({ error: "Receipt must be an upload id" }).nullable().optional(),
};

export const expenseCreateSchema = z.object(expenseFields);
export const expenseUpdateSchema = z.object(expenseFields).partial();

export type ExpenseInput = z.infer<typeof expenseCreateSchema>;

export interface Expense {
  id: string;
  costCentreId: string;
  description: string;
  category: Category;
  amount: number;
  spentOn: string;
  notes: string | null;
  receipt: string | null;
  status: Status;
  claimantId: string;
  approvedBy: string | null;
}

export interface ExpensePage {
  items: Expense[];
  total: number;
}

export interface Upload {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

export function isAllowedReceiptType(contentType: string): boolean {
  const t = contentType.toLowerCase().split(";")[0].trim();
  return t.startsWith("image/") || t === "application/pdf";
}

export const EXPENSE_FILTERS = [
  "status",
  "category",
  "costCentreId",
  "claimantId",
  "amount.gte",
  "amount.lte",
  "spentOn.gte",
  "spentOn.lt",
] as const;
