import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { costCentres, expenses } from '../db/schema.ts';
import type { ExpenseCategory, ExpenseStatus } from '../shared/expense.ts';
import { centsToEuros } from '../shared/money.ts';
import type { CostCentre, Expense } from '../shared/types.ts';

export type CentreRow = typeof costCentres.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;

/** Expenses that count against a cost centre's budget. */
export const COUNTED_STATUSES: string[] = ['approved', 'paid'];

export async function approvedCentsByCentre(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({
      id: expenses.costCentreId,
      total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::int`,
    })
    .from(expenses)
    .where(inArray(expenses.status, COUNTED_STATUSES))
    .groupBy(expenses.costCentreId);
  return new Map(rows.map((row) => [row.id, Number(row.total)] as const));
}

export async function approvedCentsOf(db: Db, centreId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::int` })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, centreId), inArray(expenses.status, COUNTED_STATUSES)));
  return Number(row.total);
}

export function serializeCentre(row: CentreRow, approvedCents: number): CostCentre {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: centsToEuros(row.budgetCents),
    approvedTotal: centsToEuros(approvedCents),
  };
}

export function serializeExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category as ExpenseCategory,
    amount: centsToEuros(row.amountCents),
    spentOn: row.spentOn,
    notes: row.notes,
    receipt: row.receiptId,
    status: row.status as ExpenseStatus,
    claimantId: row.claimantId,
    approvedBy: row.approvedBy,
  };
}
