import { randomUUID } from "node:crypto";
import express from "express";
import type { Request, RequestHandler, Router } from "express";
import { and, asc, count, eq, gt, gte, inArray, lt, lte } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres } from "../db/cost-centres.ts";
import { expenses } from "../db/expenses.ts";
import type { ExpenseRow } from "../db/expenses.ts";
import { files } from "../db/files.ts";
import { fromCents, isRealDate, toCents } from "../shared/common.ts";
import {
  expenseCreateSchema,
  expenseStatuses,
  expenseUpdateSchema,
  isExpenseCategory,
  isExpenseStatus,
  RECEIPT_REQUIRED_ABOVE,
} from "../shared/expenses.ts";
import type { ExpenseStatus } from "../shared/expenses.ts";
import { isReceiptType } from "../shared/files.ts";
import { HttpError, parseBody, requireCaller, requireRole } from "./http.ts";
import type { Caller } from "./http.ts";
import { approvedCentsByCentre, expenseOr404, findCostCentre, serializeExpense } from "./serialize.ts";

const NUMBER = /^-?\d+(\.\d+)?$/;
const INTEGER = /^\d+$/;

function queryValue(req: Request, key: string): string | undefined {
  let v: unknown = (req.query as Record<string, unknown>)[key];
  if (Array.isArray(v)) v = v[0];
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function numberParam(req: Request, key: string): number | undefined {
  const v = queryValue(req, key);
  if (v === undefined) return undefined;
  if (!NUMBER.test(v)) throw new HttpError(400, `${key} must be a number`);
  return Number(v);
}

function dateParam(req: Request, key: string): string | undefined {
  const v = queryValue(req, key);
  if (v === undefined) return undefined;
  if (!isRealDate(v)) throw new HttpError(400, `${key} must be a day written as YYYY-MM-DD`);
  return v;
}

/** The filters of /expenses and /expenses.csv, as one SQL condition. */
function expenseFilters(req: Request, defaultStatus?: ExpenseStatus): SQL | undefined {
  const conds: SQL[] = [];

  const status = queryValue(req, "status");
  if (status !== undefined) {
    const list = status.split(",").map((s) => s.trim()).filter(Boolean);
    for (const s of list) {
      if (!isExpenseStatus(s)) throw new HttpError(400, `status must be one of ${expenseStatuses.join(", ")}`);
    }
    conds.push(inArray(expenses.status, list));
  } else if (defaultStatus) {
    conds.push(eq(expenses.status, defaultStatus));
  }

  const category = queryValue(req, "category");
  if (category !== undefined) {
    const list = category.split(",").map((s) => s.trim()).filter(Boolean);
    for (const c of list) {
      if (!isExpenseCategory(c)) {
        throw new HttpError(400, "category must be one of travel, meals, lodging, equipment, other");
      }
    }
    conds.push(inArray(expenses.category, list));
  }

  const costCentreId = queryValue(req, "costCentreId");
  if (costCentreId !== undefined) conds.push(eq(expenses.costCentreId, costCentreId));
  const claimantId = queryValue(req, "claimantId");
  if (claimantId !== undefined) conds.push(eq(expenses.claimantId, claimantId));

  const amountGte = numberParam(req, "amount.gte");
  if (amountGte !== undefined) conds.push(gte(expenses.amountCents, Math.ceil(amountGte * 100 - 1e-6)));
  const amountLte = numberParam(req, "amount.lte");
  if (amountLte !== undefined) conds.push(lte(expenses.amountCents, Math.floor(amountLte * 100 + 1e-6)));

  const spentGte = dateParam(req, "spentOn.gte");
  if (spentGte !== undefined) conds.push(gte(expenses.spentOn, spentGte));
  const spentGt = dateParam(req, "spentOn.gt");
  if (spentGt !== undefined) conds.push(gt(expenses.spentOn, spentGt));
  const spentLt = dateParam(req, "spentOn.lt");
  if (spentLt !== undefined) conds.push(lt(expenses.spentOn, spentLt));
  const spentLte = dateParam(req, "spentOn.lte");
  if (spentLte !== undefined) conds.push(lte(expenses.spentOn, spentLte));

  return conds.length ? and(...conds) : undefined;
}

async function checkReferences(db: Db, costCentreId: string | undefined, receipt: string | null | undefined) {
  if (costCentreId !== undefined && !(await findCostCentre(db, costCentreId))) {
    throw new HttpError(400, `costCentreId: no cost centre with id ${costCentreId}`);
  }
  if (receipt !== undefined && receipt !== null) {
    const [file] = await db
      .select({ id: files.id, contentType: files.contentType })
      .from(files)
      .where(eq(files.id, receipt));
    if (!file) throw new HttpError(400, `receipt: no upload with id ${receipt}`);
    if (!isReceiptType(file.contentType)) {
      throw new HttpError(400, "receipt: a receipt must be an image or a PDF");
    }
  }
}

function csvCell(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** GET /expenses.csv: the approved expenses (or the given status) for the bank. */
export function expensesCsv(db: Db): RequestHandler {
  return async (req, res) => {
    requireRole(req, "finance", "manager");
    const where = expenseFilters(req, "approved");
    const rows = await db
      .select({ e: expenses, code: costCentres.code })
      .from(expenses)
      .innerJoin(costCentres, eq(costCentres.id, expenses.costCentreId))
      .where(where)
      .orderBy(asc(expenses.spentOn), asc(expenses.seq));
    const header = [
      "id",
      "description",
      "category",
      "amount",
      "spentOn",
      "costCentreId",
      "costCentreCode",
      "claimantId",
      "approvedBy",
      "status",
    ];
    const lines = [header.join(",")];
    for (const { e, code } of rows) {
      lines.push(
        [
          e.id,
          e.description,
          e.category,
          fromCents(e.amountCents).toFixed(2),
          e.spentOn,
          e.costCentreId,
          code,
          e.claimantId,
          e.approvedBy,
          e.status,
        ]
          .map(csvCell)
          .join(","),
      );
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="expenses.csv"');
    res.status(200).send(lines.join("\n") + "\n");
  };
}

function requireOwner(row: ExpenseRow, caller: Caller, what: string): void {
  if (row.claimantId !== caller.id) throw new HttpError(403, `Only the owner of an expense may ${what} it`);
}

function requireStatus(row: ExpenseRow, status: ExpenseStatus, what: string): void {
  if (row.status !== status) throw new HttpError(409, `Only a ${status} expense can be ${what}; this one is ${row.status}`);
}

export function expensesRouter(db: Db): Router {
  const router = express.Router();

  async function update(id: string, from: ExpenseStatus, patch: Partial<typeof expenses.$inferInsert>) {
    const [row] = await db
      .update(expenses)
      .set(patch)
      .where(and(eq(expenses.id, id), eq(expenses.status, from)))
      .returning();
    if (!row) throw new HttpError(409, "The expense changed meanwhile; try again");
    return serializeExpense(row);
  }

  router.get("/", async (req, res) => {
    const where = expenseFilters(req);
    const limitRaw = queryValue(req, "limit");
    const offsetRaw = queryValue(req, "offset");
    if (limitRaw !== undefined && !INTEGER.test(limitRaw)) throw new HttpError(400, "limit must be a whole number");
    if (offsetRaw !== undefined && !INTEGER.test(offsetRaw)) throw new HttpError(400, "offset must be a whole number");
    const limit = Math.min(limitRaw === undefined ? 20 : Number(limitRaw), 1000);
    const offset = offsetRaw === undefined ? 0 : Number(offsetRaw);
    const rows = await db
      .select()
      .from(expenses)
      .where(where)
      .orderBy(asc(expenses.seq))
      .limit(limit)
      .offset(offset);
    const [{ n }] = await db.select({ n: count() }).from(expenses).where(where);
    res.json({ items: rows.map(serializeExpense), total: Number(n) });
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const body = parseBody(expenseCreateSchema, req.body);
    await checkReferences(db, body.costCentreId, body.receipt);
    const [row] = await db
      .insert(expenses)
      .values({
        id: randomUUID(),
        costCentreId: body.costCentreId,
        description: body.description,
        category: body.category,
        amountCents: toCents(body.amount),
        spentOn: body.spentOn,
        notes: body.notes ?? null,
        receipt: body.receipt ?? null,
        status: "draft",
        claimantId: caller.id,
        approvedBy: null,
      })
      .returning();
    res.status(201).json(serializeExpense(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(serializeExpense(await expenseOr404(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    requireOwner(row, caller, "change");
    requireStatus(row, "draft", "changed");
    const body = parseBody(expenseUpdateSchema, req.body);
    await checkReferences(db, body.costCentreId, body.receipt);
    const patch: Partial<typeof expenses.$inferInsert> = {};
    if (body.costCentreId !== undefined) patch.costCentreId = body.costCentreId;
    if (body.description !== undefined) patch.description = body.description;
    if (body.category !== undefined) patch.category = body.category;
    if (body.amount !== undefined) patch.amountCents = toCents(body.amount);
    if (body.spentOn !== undefined) patch.spentOn = body.spentOn;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.receipt !== undefined) patch.receipt = body.receipt;
    if (Object.keys(patch).length === 0) {
      res.json(serializeExpense(row));
      return;
    }
    res.json(await update(row.id, "draft", patch));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    requireOwner(row, caller, "delete");
    requireStatus(row, "draft", "deleted");
    await db.delete(expenses).where(and(eq(expenses.id, row.id), eq(expenses.status, "draft")));
    res.status(204).end();
  });

  router.post("/:id/submit", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    requireOwner(row, caller, "send in");
    requireStatus(row, "draft", "sent in");
    if (row.amountCents > RECEIPT_REQUIRED_ABOVE * 100 && !row.receipt) {
      throw new HttpError(409, `An expense over ${RECEIPT_REQUIRED_ABOVE} euros needs a receipt before it is sent in`);
    }
    res.json(await update(row.id, "draft", { status: "submitted" }));
  });

  router.post("/:id/approve", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    if (caller.role !== "manager") throw new HttpError(403, "Only a manager may approve an expense");
    if (row.claimantId === caller.id) throw new HttpError(403, "A manager cannot approve their own expense");
    requireStatus(row, "submitted", "approved");
    const centre = await findCostCentre(db, row.costCentreId);
    if (centre) {
      const used = (await approvedCentsByCentre(db, centre.id)).get(centre.id) ?? 0;
      if (used + row.amountCents > centre.budgetCents) {
        throw new HttpError(
          409,
          `Approving this expense would take cost centre ${centre.code} over its budget of ${fromCents(centre.budgetCents)} euros`,
        );
      }
    }
    res.json(await update(row.id, "submitted", { status: "approved", approvedBy: caller.id }));
  });

  router.post("/:id/reject", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    if (caller.role !== "manager") throw new HttpError(403, "Only a manager may reject an expense");
    if (row.claimantId === caller.id) throw new HttpError(403, "A manager cannot reject their own expense");
    requireStatus(row, "submitted", "rejected");
    res.json(await update(row.id, "submitted", { status: "rejected" }));
  });

  router.post("/:id/reopen", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    requireOwner(row, caller, "reopen");
    requireStatus(row, "rejected", "reopened");
    res.json(await update(row.id, "rejected", { status: "draft" }));
  });

  router.post("/:id/pay", async (req, res) => {
    const caller = requireCaller(req);
    const row = await expenseOr404(db, req.params.id);
    if (caller.role !== "finance") throw new HttpError(403, "Only finance may pay an expense");
    requireStatus(row, "approved", "paid");
    res.json(await update(row.id, "approved", { status: "paid" }));
  });

  return router;
}
