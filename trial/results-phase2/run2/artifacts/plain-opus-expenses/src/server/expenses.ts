import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gte, inArray, lt, lte, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres, expenses, files, type ExpenseRow } from "../db/schema.ts";
import {
  CATEGORIES,
  MOVE_RULES,
  MOVES,
  RECEIPT_REQUIRED_ABOVE,
  STATUSES,
  expenseCreateSchema,
  expenseUpdateSchema,
  type Expense,
  type Move,
} from "../shared/expenses.ts";
import { fromCents, isValidIsoDate, isWholeCents, toCents } from "../shared/money.ts";
import { badRequest, conflict, forbidden, h, notFound, parseBody, requireCaller, requireRole } from "./http.ts";

export function expenseOut(row: ExpenseRow): Expense {
  return {
    id: row.id,
    costCentreId: row.costCentreId,
    description: row.description,
    category: row.category as Expense["category"],
    amount: fromCents(row.amountCents),
    spentOn: row.spentOn,
    notes: row.notes,
    receipt: row.receipt,
    status: row.status as Expense["status"],
    claimantId: row.claimantId,
    approvedBy: row.approvedBy,
  };
}

function q(req: Request, key: string): string | undefined {
  const v = req.query[key];
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string") return undefined;
  return s.trim() === "" ? undefined : s.trim();
}

function amountParam(req: Request, key: string): number | undefined {
  const s = q(req, key);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || !isWholeCents(n)) throw badRequest(`${key} must be an amount in euros`);
  return n;
}

function dayParam(req: Request, key: string): string | undefined {
  const s = q(req, key);
  if (s === undefined) return undefined;
  if (!isValidIsoDate(s)) throw badRequest(`${key} must be a day written YYYY-MM-DD`);
  return s;
}

function listParam<T extends string>(req: Request, key: string, allowed: readonly T[]): T[] | undefined {
  const s = q(req, key);
  if (s === undefined) return undefined;
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  for (const p of parts) {
    if (!allowed.includes(p as T)) throw badRequest(`${key} must be one of ${allowed.join(", ")}`);
  }
  return parts as T[];
}

/** The filters /expenses and /expenses.csv share. */
export function expenseFilters(req: Request, defaults: { status?: string[] } = {}): SQL | undefined {
  const conds: (SQL | undefined)[] = [];
  const status = listParam(req, "status", STATUSES) ?? defaults.status;
  if (status) conds.push(inArray(expenses.status, status));
  const category = listParam(req, "category", CATEGORIES);
  if (category) conds.push(inArray(expenses.category, category));
  const cc = q(req, "costCentreId");
  if (cc) conds.push(eq(expenses.costCentreId, cc));
  const claimant = q(req, "claimantId");
  if (claimant) conds.push(eq(expenses.claimantId, claimant));
  const aGte = amountParam(req, "amount.gte");
  if (aGte !== undefined) conds.push(gte(expenses.amountCents, toCents(aGte)));
  const aLte = amountParam(req, "amount.lte");
  if (aLte !== undefined) conds.push(lte(expenses.amountCents, toCents(aLte)));
  const dGte = dayParam(req, "spentOn.gte");
  if (dGte) conds.push(gte(expenses.spentOn, dGte));
  const dLt = dayParam(req, "spentOn.lt");
  if (dLt) conds.push(lt(expenses.spentOn, dLt));
  return and(...conds);
}

function intParam(req: Request, key: string, dflt: number, min: number): number {
  const s = q(req, key);
  if (s === undefined) return dflt;
  if (!/^\d+$/.test(s) || Number(s) < min) throw badRequest(`${key} must be a whole number of at least ${min}`);
  return Number(s);
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function expensesCsvHandler(db: Db) {
  return h(async (req, res) => {
    requireRole(req, ["finance", "manager"], "download expenses");
    const where = expenseFilters(req, { status: ["approved"] });
    const rows = await db
      .select({ e: expenses, code: costCentres.code })
      .from(expenses)
      .innerJoin(costCentres, eq(costCentres.id, expenses.costCentreId))
      .where(where)
      .orderBy(asc(expenses.spentOn), asc(expenses.seq));
    const cols = [
      "id",
      "spentOn",
      "description",
      "category",
      "amount",
      "costCentreId",
      "costCentreCode",
      "claimantId",
      "status",
      "approvedBy",
      "notes",
    ] as const;
    const lines = [cols.join(",")];
    for (const { e, code } of rows) {
      const o = expenseOut(e);
      const rec: Record<(typeof cols)[number], unknown> = { ...o, amount: o.amount.toFixed(2), costCentreCode: code };
      lines.push(cols.map((c) => csvCell(rec[c])).join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="expenses.csv"');
    res.status(200).send(lines.join("\r\n") + "\r\n");
  });
}

export function expensesRouter(db: Db) {
  const r = Router();

  async function load(id: string) {
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
    if (!row) throw notFound(`No expense with id ${id}`);
    return row;
  }

  async function checkRefs(body: { costCentreId?: string; receipt?: string | null }) {
    if (body.costCentreId !== undefined) {
      const [cc] = await db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.id, body.costCentreId));
      if (!cc) throw badRequest(`No cost centre with id ${body.costCentreId}`);
    }
    if (body.receipt) {
      const [f] = await db.select({ id: files.id }).from(files).where(eq(files.id, body.receipt));
      if (!f) throw badRequest(`No uploaded receipt with id ${body.receipt}`);
    }
  }

  r.get(
    "/",
    h(async (req, res) => {
      const where = expenseFilters(req);
      const limit = intParam(req, "limit", 20, 1);
      const offset = intParam(req, "offset", 0, 0);
      const [{ n }] = await db.select({ n: count() }).from(expenses).where(where);
      const rows = await db.select().from(expenses).where(where).orderBy(asc(expenses.seq)).limit(limit).offset(offset);
      res.json({ items: rows.map(expenseOut), total: Number(n) });
    }),
  );

  r.post(
    "/",
    h(async (req, res) => {
      const me = requireCaller(req);
      const body = parseBody(expenseCreateSchema, req.body);
      await checkRefs(body);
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
          receipt: body.receipt || null,
          status: "draft",
          claimantId: me.userId,
          approvedBy: null,
        })
        .returning();
      res.status(201).json(expenseOut(row));
    }),
  );

  r.get(
    "/:id",
    h(async (req, res) => {
      res.json(expenseOut(await load(String(req.params.id))));
    }),
  );

  r.patch(
    "/:id",
    h(async (req, res) => {
      const me = requireCaller(req);
      const row = await load(String(req.params.id));
      if (row.claimantId !== me.userId) throw forbidden("Only the person who filed this expense may change it");
      if (row.status !== "draft") throw conflict(`This expense is ${row.status}; only a draft can be changed`);
      const body = parseBody(expenseUpdateSchema, req.body);
      await checkRefs(body);
      const patch: Partial<ExpenseRow> = {};
      if (body.costCentreId !== undefined) patch.costCentreId = body.costCentreId;
      if (body.description !== undefined) patch.description = body.description;
      if (body.category !== undefined) patch.category = body.category;
      if (body.amount !== undefined) patch.amountCents = toCents(body.amount);
      if (body.spentOn !== undefined) patch.spentOn = body.spentOn;
      if (body.notes !== undefined) patch.notes = body.notes;
      if (body.receipt !== undefined) patch.receipt = body.receipt || null;
      const [updated] = Object.keys(patch).length
        ? await db.update(expenses).set(patch).where(eq(expenses.id, row.id)).returning()
        : [row];
      res.json(expenseOut(updated));
    }),
  );

  r.delete(
    "/:id",
    h(async (req, res) => {
      const me = requireCaller(req);
      const row = await load(String(req.params.id));
      if (row.claimantId !== me.userId) throw forbidden("Only the person who filed this expense may delete it");
      if (row.status !== "draft") throw conflict(`This expense is ${row.status}; only a draft can be deleted`);
      await db.delete(expenses).where(eq(expenses.id, row.id));
      res.status(204).end();
    }),
  );

  for (const move of MOVES) {
    r.post(
      `/:id/${move}`,
      h(async (req, res) => {
        const me = requireCaller(req);
        const id = String(req.params.id);
        const updated = await db.transaction(async (tx) => {
          const [row] = await tx.select().from(expenses).where(eq(expenses.id, id));
          if (!row) throw notFound(`No expense with id ${id}`);
          checkMayMove(move, row, me);
          const rule = MOVE_RULES[move];
          if (row.status !== rule.from) {
            throw conflict(`Cannot ${move} an expense that is ${row.status}; it must be ${rule.from}`);
          }
          const patch: Partial<ExpenseRow> = { status: rule.to };
          if (move === "submit" && row.amountCents > RECEIPT_REQUIRED_ABOVE * 100 && !row.receipt) {
            throw conflict(`An expense over ${RECEIPT_REQUIRED_ABOVE} euros needs a receipt before it is sent in`);
          }
          if (move === "approve") {
            const [cc] = await tx.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
            const [{ used }] = await tx
              .select({ used: sql<string>`coalesce(sum(${expenses.amountCents}), 0)` })
              .from(expenses)
              .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
            if (Number(used) + row.amountCents > cc.budgetCents) {
              throw conflict(
                `Approving would take cost centre ${cc.code} over its budget of ${fromCents(cc.budgetCents)} euros (${fromCents(Number(used))} already used)`,
              );
            }
            patch.approvedBy = me.userId;
          }
          if (move === "reopen") patch.approvedBy = null;
          const [u] = await tx.update(expenses).set(patch).where(eq(expenses.id, row.id)).returning();
          return u;
        });
        res.json(expenseOut(updated));
      }),
    );
  }

  return r;
}

function checkMayMove(move: Move, row: ExpenseRow, me: { userId: string; role: string | null }) {
  const own = row.claimantId === me.userId;
  switch (move) {
    case "submit":
    case "reopen":
      if (!own) throw forbidden(`Only the person who filed this expense may ${move} it`);
      return;
    case "approve":
    case "reject":
      if (me.role !== "manager") throw forbidden(`Only a manager may ${move} expenses`);
      if (own) throw forbidden(`A manager may not ${move} their own expense`);
      return;
    case "pay":
      if (me.role !== "finance") throw forbidden("Only finance may pay expenses");
      return;
  }
}
