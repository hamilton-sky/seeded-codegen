import { z } from "zod";
import { isRealDay, isWholeCents, today } from "./money.ts";

export const categories = ["travel", "meals", "lodging", "equipment", "other"] as const;
export type Category = (typeof categories)[number];

export const statuses = ["draft", "submitted", "approved", "rejected", "paid"] as const;
export type ExpenseStatus = (typeof statuses)[number];

export const moves = ["submit", "approve", "reject", "reopen", "pay"] as const;
export type Move = (typeof moves)[number];

export const moveLabels: Record<Move, string> = {
  submit: "Submit",
  approve: "Approve",
  reject: "Reject",
  reopen: "Reopen",
  pay: "Pay",
};

export const moveFrom: Record<Move, ExpenseStatus> = {
  submit: "draft",
  approve: "submitted",
  reject: "submitted",
  reopen: "rejected",
  pay: "approved",
};

export const moveTo: Record<Move, ExpenseStatus> = {
  submit: "submitted",
  approve: "approved",
  reject: "rejected",
  reopen: "draft",
  pay: "paid",
};

export const movesFrom: Record<ExpenseStatus, Move[]> = {
  draft: ["submit"],
  submitted: ["approve", "reject"],
  rejected: ["reopen"],
  approved: ["pay"],
  paid: [],
};

/** Above this many euros an expense needs a receipt before it is sent in. */
export const RECEIPT_REQUIRED_ABOVE = 25;
export const MAX_AMOUNT = 5000;

export const expenseCreateSchema = z.object({
  costCentreId: z.string({ error: "Choose a cost centre" }).min(1, "Choose a cost centre"),
  description: z
    .string({ error: "Description is required" })
    .trim()
    .min(3, "Description must be 3 to 120 characters")
    .max(120, "Description must be 3 to 120 characters"),
  category: z.enum(categories, { error: "Category must be one of travel, meals, lodging, equipment or other" }),
  amount: z
    .number({ error: "Amount must be a number of euros" })
    .gt(0, "Amount must be more than 0")
    .max(MAX_AMOUNT, "Amount must be at most 5000")
    .refine(isWholeCents, "Amount must be in whole cents (at most two decimals)"),
  spentOn: z
    .string({ error: "Spent on is required (YYYY-MM-DD)" })
    .refine(isRealDay, "Spent on must be a day written YYYY-MM-DD")
    .refine((d) => d <= today(), "Spent on cannot be in the future"),
  notes: z.string({ error: "Notes must be text" }).max(2000, "Notes must be at most 2000 characters").nullish(),
  receipt: z.string({ error: "Receipt must be an upload id" }).min(1, "Receipt must be an upload id").nullish(),
});

export const expenseUpdateSchema = expenseCreateSchema.partial();

export type ExpenseInput = z.infer<typeof expenseCreateSchema>;

export type Expense = {
  id: string;
  costCentreId: string;
  description: string;
  category: Category;
  amount: number;
  spentOn: string;
  notes: string | null;
  receipt: string | null;
  status: ExpenseStatus;
  claimantId: string;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ExpensePage = { items: Expense[]; total: number };
