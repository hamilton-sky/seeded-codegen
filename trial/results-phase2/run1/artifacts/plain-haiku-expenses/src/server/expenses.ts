import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request, Response } from "express";
import { and, asc, count, desc, eq, gte, lt, lte } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres, expenses, files } from "../db/schema.ts";
import type { ExpenseRow } from "../db/schema.ts";
import { RECEIPT_THRESHOLD_EUROS, expenseInput, expensePatch, expenseQuery } from "../shared/expense.ts";
import type { ExpenseQuery, Status } from "../shared/expense.ts";
import { fromCents, toCents } from "../shared/money.ts";
import { requireCaller, requireRole } from "./auth.ts";
import type { Caller } from "./auth.ts";
import { HttpError, parseInput } from "./http.ts";
import { approvedTotals, findCentre, findExpense, toExpense } from "./records.ts";

export type Move = "submit" | "approve" | "reject" | "reopen" | "pay";

const MOVES: Record<Move, { from: Status; to: Status }> = {
  submit: { from: "draft", to: "submitted" },
  approve: { from: "submitted", to: "approved" },
  reject: { from: "submitted", to: "rejected" },
  reopen: { from: "rejected", to: "draft" },
  pay: { from: "approved", to: "paid" },
};

function isMove(name: string): name is Move {
  return Object.hasOwn(MOVES, name);
}

export function parseExpenseQuery(query: Record<string, unknown>): ExpenseQuery {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== "" && value !== undefined) cleaned[key] = value;
  }
  return parseInput(expenseQuery, cleaned);
}

function whereFor(q: ExpenseQuery): SQL | undefined {
  const conditions: SQL[] = [];
  if (q.status) conditions.push(eq(expenses.status, q.status));
  if (q.category) conditions.push(eq(expenses.category, q.category));
  if (q.costCentreId) conditions.push(eq(expenses.costCentreId, q.costCentreId));
  if (q.claimantId) conditions.push(eq(expenses.claimantId, q.claimantId));
  if (q["amount.gte"] !== undefined) conditions.push(gte(expenses.amountCents, toCents(q["amount.gte"])));
  if (q["amount.lte"] !== undefined) conditions.push(lte(expenses.amountCents, toCents(q["amount.lte"])));
  if (q["spentOn.gte"]) conditions.push(gte(expenses.spentOn, q["spentOn.gte"]));
  if (q["spentOn.lt"]) conditions.push(lt(expenses.spentOn, q["spentOn.lt"]));
  return conditions.length > 0 ? and(...conditions) : undefined;
}

export async function findExpenses(db: Db, q: ExpenseQuery, paged: boolean) {
  const where = whereFor(q);
  const base = db
    .select()
    .from(expenses)
    .where(where)
    .orderBy(desc(expenses.spentOn), asc(expenses.id));
  const rows = paged ? await base.limit(q.limit).offset(q.offset) : await base;
  const [{ value: total }] = await db.select({ value: count() }).from(expenses).where(where);
  return { items: rows.map(toExpense), total };
}

async function checkReferences(db: Db, refs: { costCentreId?: string; receipt?: string | null }) {
  if (refs.costCentreId !== undefined) {
    const [centre] = await db
      .select({ id: costCentres.id })
      .from(costCentres)
      .where(eq(costCentres.id, refs.costCentreId));
    if (!centre) throw new HttpError(400, "No cost centre with that id");
  }
  if (refs.receipt) {
    const [file] = await db.select({ id: files.id }).from(files).where(eq(files.id, refs.receipt));
    if (!file) throw new HttpError(400, "No receipt with that id");
  }
}

function ownerOnly(caller: Caller, row: ExpenseRow): void {
  if (row.claimantId !== caller.id) {
    throw new HttpError(403, "Only the owner of an expense can do that");
  }
}

function draftOnly(row: ExpenseRow): void {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft expense can be changed or deleted");
  }
}

async function ensureWithinBudget(db: Db, row: ExpenseRow): Promise<void> {
  const centre = await findCentre(db, row.costCentreId);
  const used = (await approvedTotals(db, row.costCentreId)).get(row.costCentreId) ?? 0;
  if (used + row.amountCents > centre.budgetCents) {
    throw new HttpError(409, `Approving this expense would take ${centre.code} over its budget`);
  }
}

export function expensesRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const q = parseExpenseQuery(req.query);
    res.json(await findExpenses(db, q, true));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const input = parseInput(expenseInput, req.body);
    await checkReferences(db, { costCentreId: input.costCentreId, receipt: input.receipt });
    const [row] = await db
      .insert(expenses)
      .values({
        id: randomUUID(),
        costCentreId: input.costCentreId,
        description: input.description,
        category: input.category,
        amountCents: toCents(input.amount),
        spentOn: input.spentOn,
        notes: input.notes || null,
        receiptId: input.receipt || null,
        status: "draft",
        claimantId: caller.id,
        approvedBy: null,
      })
      .returning();
    res.status(201).json(toExpense(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(toExpense(await findExpense(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await findExpense(db, req.params.id);
    const patch = parseInput(expensePatch, req.body);
    ownerOnly(caller, row);
    draftOnly(row);
    await checkReferences(db, { costCentreId: patch.costCentreId, receipt: patch.receipt });
    const [updated] = await db
      .update(expenses)
      .set({
        costCentreId: patch.costCentreId ?? row.costCentreId,
        description: patch.description ?? row.description,
        category: patch.category ?? row.category,
        amountCents: patch.amount === undefined ? row.amountCents : toCents(patch.amount),
        spentOn: patch.spentOn ?? row.spentOn,
        notes: patch.notes === undefined ? row.notes : patch.notes || null,
        receiptId: patch.receipt === undefined ? row.receiptId : patch.receipt || null,
      })
      .where(eq(expenses.id, row.id))
      .returning();
    res.json(toExpense(updated));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await findExpense(db, req.params.id);
    ownerOnly(caller, row);
    draftOnly(row);
    await db.delete(expenses).where(eq(expenses.id, row.id));
    res.status(204).end();
  });

  router.post("/:id/:move", async (req, res) => {
    const name = req.params.move;
    if (!isMove(name)) throw new HttpError(404, "No such action on an expense");
    const caller = requireCaller(req);
    if (name === "approve" || name === "reject") requireRole(caller, ["manager"]);
    if (name === "pay") requireRole(caller, ["finance"]);
    const row = await findExpense(db, req.params.id);
    if (name === "approve" || name === "reject") {
      if (row.claimantId === caller.id) {
        throw new HttpError(403, "You cannot approve or reject your own expense");
      }
    }
    if (name === "submit" || name === "reopen") ownerOnly(caller, row);

    const rule = MOVES[name];
    if (row.status !== rule.from) {
      throw new HttpError(409, `Cannot ${name} an expense that is ${row.status}`);
    }
    if (name === "submit" && fromCents(row.amountCents) > RECEIPT_THRESHOLD_EUROS && !row.receiptId) {
      throw new HttpError(409, "Expenses over 25 euros need a receipt before they are sent in");
    }
    let approvedBy = row.approvedBy;
    if (name === "approve") {
      await ensureWithinBudget(db, row);
      approvedBy = caller.id;
    }
    const [updated] = await db
      .update(expenses)
      .set({ status: rule.to, approvedBy })
      .where(and(eq(expenses.id, row.id), eq(expenses.status, rule.from)))
      .returning();
    if (!updated) throw new HttpError(409, "The expense changed meanwhile; reload and try again");
    res.json(toExpense(updated));
  });

  return router;
}

// GET /expenses.csv: the bank's spreadsheet, for managers and finance.
export function exportExpensesCsv(db: Db) {
  return async (req: Request, res: Response): Promise<void> => {
    requireRole(requireCaller(req), ["manager", "finance"]);
    const q = parseExpenseQuery(req.query);
    const { items } = await findExpenses(db, q, false);
    const header = ["id", "description", "category", "amount", "spentOn", "status", "costCentreId", "claimantId", "approvedBy", "notes", "receipt"];
    const cell = (value: string | null): string => {
      if (value === null) return "";
      return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    };
    const lines = [header.join(",")];
    for (const e of items) {
      lines.push(
        [e.id, e.description, e.category, e.amount.toFixed(2), e.spentOn, e.status, e.costCentreId, e.claimantId, e.approvedBy, e.notes, e.receipt]
          .map((value) => cell(value === null || value === undefined ? null : String(value)))
          .join(","),
      );
    }
    res.type("text/csv");
    res.set("Content-Disposition", 'attachment; filename="expenses.csv"');
    res.send(`${lines.join("\r\n")}\r\n`);
  };
}
