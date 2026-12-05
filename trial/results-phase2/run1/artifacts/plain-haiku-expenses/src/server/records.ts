import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres, expenses, files } from "../db/schema.ts";
import type { CostCentreRow, ExpenseRow, FileRow } from "../db/schema.ts";
import { fromCents } from "../shared/money.ts";
import { HttpError } from "./http.ts";

export function toCostCentre(row: CostCentreRow, approvedCents: number) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: fromCents(row.budgetCents),
    approvedTotal: fromCents(approvedCents),
  };
}

export function toExpense(row: ExpenseRow) {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category,
    amount: fromCents(row.amountCents),
    spentOn: row.spentOn,
    notes: row.notes,
    receipt: row.receiptId,
    status: row.status,
    claimantId: row.claimantId,
    approvedBy: row.approvedBy,
  };
}

export async function findCentre(db: Db, id: string): Promise<CostCentreRow> {
  const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id));
  if (!row) throw new HttpError(404, "No cost centre with that id");
  return row;
}

export async function findExpense(db: Db, id: string): Promise<ExpenseRow> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw new HttpError(404, "No expense with that id");
  return row;
}

export async function findFile(db: Db, id: string): Promise<FileRow> {
  const [row] = await db.select().from(files).where(eq(files.id, id));
  if (!row) throw new HttpError(404, "No file with that id");
  return row;
}

export async function ensureCodeFree(db: Db, code: string, exceptId?: string): Promise<void> {
  const [row] = await db
    .select({ id: costCentres.id })
    .from(costCentres)
    .where(eq(costCentres.code, code));
  if (row && row.id !== exceptId) {
    throw new HttpError(409, `The code ${code} is already taken`);
  }
}

// Cents already used by approved and paid expenses, per cost centre.
export async function approvedTotals(db: Db, costCentreId?: string): Promise<Map<string, number>> {
  const approved = inArray(expenses.status, ["approved", "paid"]);
  const rows = await db
    .select({ centre: expenses.costCentreId, cents: expenses.amountCents })
    .from(expenses)
    .where(costCentreId ? and(approved, eq(expenses.costCentreId, costCentreId)) : approved);
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.centre, (totals.get(row.centre) ?? 0) + row.cents);
  }
  return totals;
}
