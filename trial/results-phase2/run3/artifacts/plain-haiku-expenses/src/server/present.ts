import type { CostCentreRow, ExpenseRow } from '../db/schema.ts';
import type { CostCentre, Expense } from '../shared/models.ts';
import type { ExpenseCategory, ExpenseStatus } from '../shared/expense.ts';

export function presentCentre(row: CostCentreRow, approvedCents: number): CostCentre {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: row.budgetCents / 100,
    approvedTotal: approvedCents / 100,
  };
}

export function presentExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category as ExpenseCategory,
    amount: row.amountCents / 100,
    spentOn: row.spentOn,
    notes: row.notes ?? null,
    receipt: row.receiptId ?? null,
    status: row.status as ExpenseStatus,
    claimantId: row.claimantId,
    approvedBy: row.approvedBy ?? null,
  };
}
