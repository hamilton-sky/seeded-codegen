import { z } from "zod";
import { hasWholeCents, isRealDate, latestToday } from "./common.ts";

export const expenseCategories = ["travel", "meals", "lodging", "equipment", "other"] as const;
export type ExpenseCategory = (typeof expenseCategories)[number];

export const expenseStatuses = ["draft", "submitted", "approved", "rejected", "paid"] as const;
export type ExpenseStatus = (typeof expenseStatuses)[number];

export const expenseMoves = ["submit", "approve", "reject", "reopen", "pay"] as const;
export type ExpenseMove = (typeof expenseMoves)[number];

/** The moves an expense in each status may make. */
export const movesFrom: Record<ExpenseStatus, readonly ExpenseMove[]> = {
  draft: ["submit"],
  submitted: ["approve", "reject"],
  approved: ["pay"],
  rejected: ["reopen"],
  paid: [],
};

/** Where each move takes an expense. */
export const moveTarget: Record<ExpenseMove, ExpenseStatus> = {
  submit: "submitted",
  approve: "approved",
  reject: "rejected",
  reopen: "draft",
  pay: "paid",
};

/** Expenses above this many euros need a receipt before they are sent in. */
export const RECEIPT_REQUIRED_ABOVE = 25;
export const MAX_AMOUNT = 5000;

export function isExpenseStatus(s: string): s is ExpenseStatus {
  return (expenseStatuses as readonly string[]).includes(s);
}

export function isExpenseCategory(s: string): s is ExpenseCategory {
  return (expenseCategories as readonly string[]).includes(s);
}

export const expenseCreateSchema = z.object({
  costCentreId: z.string({ error: "Cost centre is required" }).min(1, "Cost centre is required"),
  description: z
    .string({ error: "Description is required" })
    .trim()
    .min(3, "Description must be 3 to 120 characters")
    .max(120, "Description must be 3 to 120 characters"),
  category: z.enum(expenseCategories, {
    error: "Category must be one of travel, meals, lodging, equipment or other",
  }),
  amount: z
    .number({ error: (iss) => (iss.input === undefined ? "Amount is required" : "Amount must be a number") })
    .gt(0, "Amount must be more than 0")
    .max(MAX_AMOUNT, "Amount must be at most 5000")
    .refine(hasWholeCents, "Amount must be in whole cents (at most two decimals)"),
  spentOn: z
    .string({ error: "Spent on is required" })
    .refine(isRealDate, "Spent on must be a day written as YYYY-MM-DD")
    .refine((d) => !isRealDate(d) || d <= latestToday(), "Spent on cannot be a day in the future"),
  notes: z
    .string({ error: "Notes must be text" })
    .max(2000, "Notes must be at most 2000 characters")
    .nullable()
    .optional(),
  receipt: z.string({ error: "Receipt must be the id of an upload" }).nullable().optional(),
});

export const expenseUpdateSchema = expenseCreateSchema.partial();

export type ExpenseInput = z.infer<typeof expenseCreateSchema>;
export type ExpenseUpdate = z.infer<typeof expenseUpdateSchema>;

export interface Expense {
  id: string;
  costCentreId: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  spentOn: string;
  notes: string | null;
  receipt: string | null;
  status: ExpenseStatus;
  claimantId: string;
  approvedBy: string | null;
}

export interface ExpensePage {
  items: Expense[];
  total: number;
}
