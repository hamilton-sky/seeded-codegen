import { z } from 'zod';
import { hasAtMostTwoDecimals, isRealDay, todayIso } from './money.ts';

export const EXPENSE_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'paid'] as const;
export const EXPENSE_CATEGORIES = ['travel', 'meals', 'lodging', 'equipment', 'other'] as const;
export const EXPENSE_ACTIONS = ['submit', 'approve', 'reject', 'reopen', 'pay'] as const;

export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type ExpenseAction = (typeof EXPENSE_ACTIONS)[number];

/** Expenses above 25 euros need a receipt before they are sent in. */
export const RECEIPT_REQUIRED_OVER_CENTS = 2500;

export const expenseFields = z.object({
  costCentreId: z.string().min(1, 'cost centre is required'),
  description: z
    .string()
    .min(3, 'description needs at least 3 characters')
    .max(120, 'description is at most 120 characters'),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z
    .number()
    .gt(0, 'amount must be more than zero')
    .max(5000, 'amount is at most 5000')
    .refine(hasAtMostTwoDecimals, 'amount has more than two decimals'),
  spentOn: z
    .string()
    .refine(isRealDay, 'spentOn must be a day like 2026-03-14')
    .refine((day) => day <= todayIso(), 'spentOn cannot be in the future'),
  notes: z.string().max(2000, 'notes are at most 2000 characters').nullish(),
  receipt: z.string().min(1, 'receipt is required').nullish(),
});

export const expenseCreate = expenseFields;
export const expenseUpdate = expenseFields.partial();

export type ExpenseInput = z.infer<typeof expenseCreate>;
