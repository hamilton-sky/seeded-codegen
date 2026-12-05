import express from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { costCentres, expenses } from "../db/schema.ts";
import { costCentreCreateSchema, costCentreUpdateSchema } from "../shared/costCentres.ts";
import type { CostCentre } from "../shared/costCentres.ts";
import { toCents } from "../shared/money.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";
import { expenseJson } from "./expenses.ts";

type CentreRow = typeof costCentres.$inferSelect;

function centreJson(row: CentreRow, approvedCents: number): CostCentre {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    budget: row.budgetCents / 100,
    approvedTotal: approvedCents / 100,
  };
}

/** Cents of approved and paid expenses per cost centre. */
export async function approvedCentsByCentre(db: Db, centreId?: string): Promise<Map<string, number>> {
  const counted = inArray(expenses.status, ["approved", "paid"]);
  const rows = await db
    .select({
      id: expenses.costCentreId,
      total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)`.mapWith(Number),
    })
    .from(expenses)
    .where(centreId ? and(counted, eq(expenses.costCentreId, centreId)) : counted)
    .groupBy(expenses.costCentreId);
  return new Map(rows.map((r) => [r.id, r.total]));
}

async function findCentre(db: Db, id: string): Promise<CentreRow> {
  const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id));
  if (!row) throw new HttpError(404, `No cost centre with id ${id}`);
  return row;
}

async function centreWithTotal(db: Db, row: CentreRow): Promise<CostCentre> {
  const totals = await approvedCentsByCentre(db, row.id);
  return centreJson(row, totals.get(row.id) ?? 0);
}

async function ensureCodeFree(db: Db, code: string, exceptId?: string): Promise<void> {
  const cond = exceptId ? and(eq(costCentres.code, code), ne(costCentres.id, exceptId)) : eq(costCentres.code, code);
  const [taken] = await db.select({ id: costCentres.id }).from(costCentres).where(cond);
  if (taken) throw new HttpError(409, `The code ${code} is already taken`);
}

export function costCentresRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(costCentres).orderBy(asc(costCentres.code));
    const totals = await approvedCentsByCentre(db);
    res.json(rows.map((r) => centreJson(r, totals.get(r.id) ?? 0)));
  });

  router.post("/", async (req, res) => {
    requireRole(req, "finance");
    const input = parseBody(costCentreCreateSchema, req.body);
    await ensureCodeFree(db, input.code);
    const [row] = await db
      .insert(costCentres)
      .values({ id: randomUUID(), code: input.code, name: input.name, budgetCents: toCents(input.budget) })
      .returning();
    res.status(201).json(centreJson(row!, 0));
  });

  router.get("/:id", async (req, res) => {
    const row = await findCentre(db, req.params.id);
    res.json(await centreWithTotal(db, row));
  });

  router.get("/:id/expenses", async (req, res) => {
    const row = await findCentre(db, req.params.id);
    const items = await db
      .select()
      .from(expenses)
      .where(eq(expenses.costCentreId, row.id))
      .orderBy(asc(expenses.spentOn), asc(expenses.createdAt));
    res.json(items.map(expenseJson));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, "finance");
    const row = await findCentre(db, req.params.id);
    const input = parseBody(costCentreUpdateSchema, req.body);
    if (input.code !== undefined) await ensureCodeFree(db, input.code, row.id);
    const changes: Partial<CentreRow> = {};
    if (input.code !== undefined) changes.code = input.code;
    if (input.name !== undefined) changes.name = input.name;
    if (input.budget !== undefined) changes.budgetCents = toCents(input.budget);
    let updated = row;
    if (Object.keys(changes).length > 0) {
      const [u] = await db.update(costCentres).set(changes).where(eq(costCentres.id, row.id)).returning();
      updated = u!;
    }
    res.json(await centreWithTotal(db, updated));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "finance");
    const row = await findCentre(db, req.params.id);
    const [used] = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.costCentreId, row.id)).limit(1);
    if (used) throw new HttpError(409, `Cost centre ${row.code} has expenses and cannot be removed`);
    await db.delete(costCentres).where(eq(costCentres.id, row.id));
    res.status(204).end();
  });

  return router;
}
