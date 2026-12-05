import express from "express";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { costCentres, expenses, files } from "../db/schema.ts";
import {
  categories,
  expenseCreateSchema,
  expenseUpdateSchema,
  moveFrom,
  moveTo,
  moves,
  RECEIPT_REQUIRED_ABOVE,
  statuses,
} from "../shared/expenses.ts";
import type { Expense, Move } from "../shared/expenses.ts";
import { isRealDay, toCents } from "../shared/money.ts";
import { isReceiptType } from "../shared/files.ts";
import { HttpError, intParam, parseBody, queryParam, requireCaller, requireRole } from "./http.ts";

type ExpenseRow = typeof expenses.$inferSelect;

export function expenseJson(row: ExpenseRow): Expense {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category as Expense["category"],
    amount: row.amountCents / 100,
    spentOn: row.spentOn,
    notes: row.notes,
    receipt: row.receipt,
    status: row.status as Expense["status"],
    claimantId: row.claimantId,
    approvedBy: row.approvedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function listParam(req: Request, name: string, allowed: readonly string[]): string[] | undefined {
  const text = queryParam(req, name);
  if (text === undefined) return undefined;
  const values = text.split(",").map((v) => v.trim()).filter(Boolean);
  for (const v of values) {
    if (!allowed.includes(v)) throw new HttpError(400, `${name} must be one of ${allowed.join(", ")}`);
  }
  return values;
}

function amountParam(req: Request, name: string): number | undefined {
  const text = queryParam(req, name);
  if (text === undefined) return undefined;
  const n = Number(text);
  if (!Number.isFinite(n)) throw new HttpError(400, `${name} must be a number`);
  return toCents(n);
}

function dayParam(req: Request, name: string): string | undefined {
  const text = queryParam(req, name);
  if (text === undefined) return undefined;
  if (!isRealDay(text)) throw new HttpError(400, `${name} must be a day written YYYY-MM-DD`);
  return text;
}

/** The filters shared by the list and the CSV download. */
export function expenseWhere(req: Request, defaultStatuses?: string[]): SQL | undefined {
  const conds: SQL[] = [];
  const status = listParam(req, "status", statuses) ?? defaultStatuses;
  if (status) conds.push(inArray(expenses.status, status));
  const category = listParam(req, "category", categories);
  if (category) conds.push(inArray(expenses.category, category));
  const centre = queryParam(req, "costCentreId");
  if (centre) conds.push(eq(expenses.costCentreId, centre));
  const claimant = queryParam(req, "claimantId");
  if (claimant) conds.push(eq(expenses.claimantId, claimant));
  const minAmount = amountParam(req, "amount.gte");
  if (minAmount !== undefined) conds.push(gte(expenses.amountCents, minAmount));
  const maxAmount = amountParam(req, "amount.lte");
  if (maxAmount !== undefined) conds.push(lte(expenses.amountCents, maxAmount));
  const from = dayParam(req, "spentOn.gte");
  if (from) conds.push(gte(expenses.spentOn, from));
  const before = dayParam(req, "spentOn.lt");
  if (before) conds.push(lt(expenses.spentOn, before));
  return conds.length > 0 ? and(...conds) : undefined;
}

async function findExpense(db: Db, id: string): Promise<ExpenseRow> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw new HttpError(404, `No expense with id ${id}`);
  return row;
}

async function ensureCentre(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.id, id));
  if (!row) throw new HttpError(400, `costCentreId: no cost centre with id ${id}`);
}

async function ensureReceipt(db: Db, id: string): Promise<void> {
  const [row] = await db
    .select({ id: files.id, contentType: files.contentType })
    .from(files)
    .where(eq(files.id, id));
  if (!row) throw new HttpError(400, `receipt: no upload with id ${id}`);
  if (!isReceiptType(row.contentType)) throw new HttpError(400, "receipt: a receipt must be an image or a PDF");
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_COLUMNS = [
  "id",
  "description",
  "category",
  "amount",
  "spentOn",
  "claimantId",
  "costCentreId",
  "costCentreCode",
  "status",
  "approvedBy",
  "notes",
  "receipt",
] as const;

/** GET /expenses.csv: finance and managers only; approved expenses unless a status is asked for. */
export function expensesCsvHandler(db: Db) {
  return async (req: Request, res: Response): Promise<void> => {
    requireRole(req, "finance", "manager");
    const where = expenseWhere(req, ["approved"]);
    const rows = await db
      .select()
      .from(expenses)
      .where(where)
      .orderBy(asc(expenses.spentOn), asc(expenses.createdAt));
    const centres = await db.select({ id: costCentres.id, code: costCentres.code }).from(costCentres);
    const codes = new Map(centres.map((c) => [c.id, c.code]));
    const lines = [CSV_COLUMNS.join(",")];
    for (const row of rows) {
      const e = expenseJson(row);
      const record: Record<(typeof CSV_COLUMNS)[number], unknown> = {
        id: e.id,
        description: e.description,
        category: e.category,
        amount: e.amount,
        spentOn: e.spentOn,
        claimantId: e.claimantId,
        costCentreId: e.costCentreId,
        costCentreCode: codes.get(e.costCentreId) ?? "",
        status: e.status,
        approvedBy: e.approvedBy,
        notes: e.notes,
        receipt: e.receipt,
      };
      lines.push(CSV_COLUMNS.map((c) => csvCell(record[c])).join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="expenses.csv"');
    res.status(200).send(lines.join("\n") + "\n");
  };
}

export function expensesRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const where = expenseWhere(req);
    const limit = intParam(req, "limit", 20, 0, 1000);
    const offset = intParam(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const items = await db
      .select()
      .from(expenses)
      .where(where)
      .orderBy(desc(expenses.createdAt), asc(expenses.id))
      .limit(limit)
      .offset(offset);
    const [count] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(expenses)
      .where(where);
    res.json({ items: items.map(expenseJson), total: count?.n ?? 0 });
  });

  router.post("/", async (req, res) => {
    const who = requireCaller(req);
    const input = parseBody(expenseCreateSchema, req.body);
    await ensureCentre(db, input.costCentreId);
    if (input.receipt) await ensureReceipt(db, input.receipt);
    const [row] = await db
      .insert(expenses)
      .values({
        id: randomUUID(),
        costCentreId: input.costCentreId,
        description: input.description,
        category: input.category,
        amountCents: toCents(input.amount),
        spentOn: input.spentOn,
        notes: input.notes ?? null,
        receipt: input.receipt ?? null,
        status: "draft",
        claimantId: who.id,
        approvedBy: null,
      })
      .returning();
    res.status(201).json(expenseJson(row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(expenseJson(await findExpense(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const who = requireCaller(req);
    const row = await findExpense(db, req.params.id);
    if (row.claimantId !== who.id) throw new HttpError(403, "Only the person who filed this expense may change it");
    if (row.status !== "draft") throw new HttpError(409, `This expense is ${row.status}; only a draft can be changed`);
    const input = parseBody(expenseUpdateSchema, req.body);
    if (input.costCentreId !== undefined) await ensureCentre(db, input.costCentreId);
    if (input.receipt) await ensureReceipt(db, input.receipt);
    const changes: Partial<ExpenseRow> = {};
    if (input.costCentreId !== undefined) changes.costCentreId = input.costCentreId;
    if (input.description !== undefined) changes.description = input.description;
    if (input.category !== undefined) changes.category = input.category;
    if (input.amount !== undefined) changes.amountCents = toCents(input.amount);
    if (input.spentOn !== undefined) changes.spentOn = input.spentOn;
    if (input.notes !== undefined) changes.notes = input.notes;
    if (input.receipt !== undefined) changes.receipt = input.receipt;
    let updated = row;
    if (Object.keys(changes).length > 0) {
      changes.updatedAt = new Date();
      const [u] = await db.update(expenses).set(changes).where(eq(expenses.id, row.id)).returning();
      updated = u!;
    }
    res.json(expenseJson(updated));
  });

  router.delete("/:id", async (req, res) => {
    const who = requireCaller(req);
    const row = await findExpense(db, req.params.id);
    if (row.claimantId !== who.id) throw new HttpError(403, "Only the person who filed this expense may delete it");
    if (row.status !== "draft") throw new HttpError(409, `This expense is ${row.status}; only a draft can be deleted`);
    await db.delete(expenses).where(eq(expenses.id, row.id));
    res.status(204).end();
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move as Move;
    if (!moves.includes(move)) throw new HttpError(404, `No such move: ${req.params.move}`);
    const who = requireCaller(req);
    const row = await findExpense(db, req.params.id);
    const isOwner = row.claimantId === who.id;

    if (move === "submit" || move === "reopen") {
      if (!isOwner) throw new HttpError(403, "Only the person who filed this expense may do that");
    } else if (move === "approve" || move === "reject") {
      if (who.role !== "manager") throw new HttpError(403, "Only a manager may approve or reject expenses");
      if (isOwner) throw new HttpError(403, "A manager may not approve or reject their own expense");
    } else if (move === "pay") {
      if (who.role !== "finance") throw new HttpError(403, "Only finance may pay expenses");
    }

    if (row.status !== moveFrom[move]) {
      throw new HttpError(409, `Cannot ${move} an expense that is ${row.status}`);
    }

    if (move === "submit" && row.amountCents > RECEIPT_REQUIRED_ABOVE * 100 && !row.receipt) {
      throw new HttpError(409, `An expense over ${RECEIPT_REQUIRED_ABOVE} euros needs a receipt before it is sent in`);
    }

    if (move === "approve") {
      const [centre] = await db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
      const [used] = await db
        .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)`.mapWith(Number) })
        .from(expenses)
        .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
      const usedCents = used?.total ?? 0;
      if (centre && usedCents + row.amountCents > centre.budgetCents) {
        throw new HttpError(
          409,
          `Approving this would take ${centre.code} over its budget of ${centre.budgetCents / 100} euros`,
        );
      }
    }

    const changes: Partial<ExpenseRow> = { status: moveTo[move], updatedAt: new Date() };
    if (move === "approve") changes.approvedBy = who.id;
    if (move === "reject" || move === "reopen") changes.approvedBy = null;
    const [updated] = await db.update(expenses).set(changes).where(eq(expenses.id, row.id)).returning();
    res.json(expenseJson(updated!));
  });

  return router;
}
