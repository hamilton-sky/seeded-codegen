import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres, expenses, type CostCentreRow } from "../db/schema.ts";
import { costCentreCreateSchema, costCentreUpdateSchema, type CostCentre } from "../shared/cost-centres.ts";
import { fromCents, toCents } from "../shared/money.ts";
import { conflict, h, notFound, parseBody, requireRole } from "./http.ts";
import { expenseOut } from "./expenses.ts";

export async function approvedTotals(db: Db, ids?: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: expenses.costCentreId, total: sql<string>`coalesce(sum(${expenses.amountCents}), 0)` })
    .from(expenses)
    .where(
      and(
        inArray(expenses.status, ["approved", "paid"]),
        ids ? inArray(expenses.costCentreId, ids.length ? ids : ["-"]) : undefined,
      ),
    )
    .groupBy(expenses.costCentreId);
  return new Map(rows.map((r) => [r.id, Number(r.total)]));
}

function out(row: CostCentreRow, totalCents: number): CostCentre {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: fromCents(row.budgetCents),
    approvedTotal: fromCents(totalCents),
  };
}

export function costCentresRouter(db: Db) {
  const r = Router();

  async function load(id: string) {
    const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id));
    if (!row) throw notFound(`No cost centre with id ${id}`);
    return row;
  }

  async function codeTaken(code: string, exceptId?: string) {
    const [row] = await db
      .select({ id: costCentres.id })
      .from(costCentres)
      .where(and(eq(costCentres.code, code), exceptId ? ne(costCentres.id, exceptId) : undefined));
    return Boolean(row);
  }

  async function present(row: CostCentreRow) {
    const totals = await approvedTotals(db, [row.id]);
    return out(row, totals.get(row.id) ?? 0);
  }

  r.get(
    "/",
    h(async (_req, res) => {
      const rows = await db.select().from(costCentres).orderBy(asc(costCentres.seq));
      const totals = await approvedTotals(db);
      res.json(rows.map((row) => out(row, totals.get(row.id) ?? 0)));
    }),
  );

  r.post(
    "/",
    h(async (req, res) => {
      requireRole(req, ["finance"], "set up cost centres");
      const body = parseBody(costCentreCreateSchema, req.body);
      if (await codeTaken(body.code)) throw conflict(`The code ${body.code} is already taken`);
      const [row] = await db
        .insert(costCentres)
        .values({ id: randomUUID(), code: body.code, name: body.name, budgetCents: toCents(body.budget) })
        .returning();
      res.status(201).json(out(row, 0));
    }),
  );

  r.get(
    "/:id",
    h(async (req, res) => {
      res.json(await present(await load(String(req.params.id))));
    }),
  );

  r.get(
    "/:id/expenses",
    h(async (req, res) => {
      const row = await load(String(req.params.id));
      const rows = await db.select().from(expenses).where(eq(expenses.costCentreId, row.id)).orderBy(asc(expenses.seq));
      res.json(rows.map(expenseOut));
    }),
  );

  r.patch(
    "/:id",
    h(async (req, res) => {
      requireRole(req, ["finance"], "change cost centres");
      const row = await load(String(req.params.id));
      const body = parseBody(costCentreUpdateSchema, req.body);
      if (body.code !== undefined && body.code !== row.code && (await codeTaken(body.code, row.id))) {
        throw conflict(`The code ${body.code} is already taken`);
      }
      const patch: Partial<CostCentreRow> = {};
      if (body.code !== undefined) patch.code = body.code;
      if (body.name !== undefined) patch.name = body.name;
      if (body.budget !== undefined) patch.budgetCents = toCents(body.budget);
      const [updated] = Object.keys(patch).length
        ? await db.update(costCentres).set(patch).where(eq(costCentres.id, row.id)).returning()
        : [row];
      res.json(await present(updated));
    }),
  );

  r.delete(
    "/:id",
    h(async (req, res) => {
      requireRole(req, ["finance"], "remove cost centres");
      const row = await load(String(req.params.id));
      const [used] = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.costCentreId, row.id)).limit(1);
      if (used) throw conflict(`Cost centre ${row.code} has expenses and cannot be removed`);
      await db.delete(costCentres).where(eq(costCentres.id, row.id));
      res.status(204).end();
    }),
  );

  return r;
}
