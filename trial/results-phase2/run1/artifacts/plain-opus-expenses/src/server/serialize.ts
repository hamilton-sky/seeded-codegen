import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres } from "../db/cost-centres.ts";
import type { CostCentreRow } from "../db/cost-centres.ts";
import { expenses } from "../db/expenses.ts";
import type { ExpenseRow } from "../db/expenses.ts";
import { fromCents } from "../shared/common.ts";
import type { CostCentre } from "../shared/cost-centres.ts";
import type { Expense, ExpenseCategory, ExpenseStatus } from "../shared/expenses.ts";
import { HttpError } from "./http.ts";

export function serializeExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category as ExpenseCategory,
    amount: fromCents(row.amountCents),
    spentOn: row.spentOn,
    notes: row.notes,
    receipt: row.receipt,
    status: row.status as ExpenseStatus,
    claimantId: row.claimantId,
    approvedBy: row.approvedBy,
  };
}

export function serializeCostCentre(row: CostCentreRow, approvedCents: number): CostCentre {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: fromCents(row.budgetCents),
    approvedTotal: fromCents(approvedCents),
  };
}

/** Cents of approved and paid expenses, per cost centre (or for one). */
export async function approvedCentsByCentre(db: Db, costCentreId?: string): Promise<Map<string, number>> {
  const counted = inArray(expenses.status, ["approved", "paid"]);
  const rows = await db
    .select({
      id: expenses.costCentreId,
      total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::double precision`,
    })
    .from(expenses)
    .where(costCentreId ? and(counted, eq(expenses.costCentreId, costCentreId)) : counted)
    .groupBy(expenses.costCentreId);
  return new Map(rows.map((r) => [r.id, Number(r.total)]));
}

export async function findCostCentre(db: Db, id: string): Promise<CostCentreRow | undefined> {
  const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id));
  return row;
}

export async function costCentreOr404(db: Db, id: string): Promise<CostCentreRow> {
  const row = await findCostCentre(db, id);
  if (!row) throw new HttpError(404, `No cost centre with id ${id}`);
  return row;
}

export async function loadCostCentre(db: Db, id: string): Promise<CostCentre> {
  const row = await costCentreOr404(db, id);
  const totals = await approvedCentsByCentre(db, id);
  return serializeCostCentre(row, totals.get(id) ?? 0);
}

export async function expenseOr404(db: Db, id: string): Promise<ExpenseRow> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw new HttpError(404, `No expense with id ${id}`);
  return row;
}
