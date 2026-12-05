import { z } from 'zod';
import { isIsoDay, todayIsoDay } from './dates.ts';
import { hasAtMostTwoDecimals } from './money.ts';

export const EXPENSE_CATEGORIES = ['travel', 'meals', 'lodging', 'equipment', 'other'] as const;
export const EXPENSE_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'paid'] as const;
export const EXPENSE_MOVES = ['submit', 'approve', 'reject', 'reopen', 'pay'] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export type ExpenseMove = (typeof EXPENSE_MOVES)[number];

/** Expenses above this many euros cannot be sent in without a receipt. */
export const RECEIPT_REQUIRED_ABOVE_EUROS = 25;
export const MAX_AMOUNT_EUROS = 5000;

/** A receipt is an image or a PDF. SVG is refused because it can carry script. */
export function isReceiptType(contentType: string): boolean {
  return (contentType.startsWith('image/') && contentType !== 'image/svg+xml') || contentType === 'application/pdf';
}

const expenseFields = {
  costCentreId: z.string({ error: 'Choose a cost centre' }).min(1, 'Choose a cost centre'),
  description: z
    .string({ error: 'Description is required' })
    .min(3, 'Description must be at least 3 characters')
    .max(120, 'Description can be at most 120 characters'),
  category: z.enum(EXPENSE_CATEGORIES, { error: 'Choose a category' }),
  amount: z
    .number({ error: 'Amount must be a number' })
    .gt(0, 'Amount must be more than zero')
    .max(MAX_AMOUNT_EUROS, 'Amount can be at most 5000 euros')
    .refine(hasAtMostTwoDecimals, 'Amount must be in whole cents, at most two decimals'),
  spentOn: z
    .string({ error: 'Spent on is required' })
    .refine(isIsoDay, 'Spent on must be a day as YYYY-MM-DD')
    .refine((day) => day <= todayIsoDay(), 'Spent on cannot be in the future'),
  notes: z.string().max(2000, 'Notes can be at most 2000 characters').nullish(),
  receipt: z.string().min(1, 'Receipt id is empty').nullish(),
};

export const expenseInput = z.object(expenseFields);
export const expensePatch = z.object(expenseFields).partial();

export type ExpenseInput = z.infer<typeof expenseInput>;
