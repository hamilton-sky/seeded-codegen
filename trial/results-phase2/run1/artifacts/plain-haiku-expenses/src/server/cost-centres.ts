import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres, expenses } from "../db/schema.ts";
import { costCentreInput, costCentrePatch } from "../shared/cost-centre.ts";
import { toCents } from "../shared/money.ts";
import { requireCaller, requireRole } from "./auth.ts";
import { HttpError, parseInput } from "./http.ts";
import { parseExpenseQuery, findExpenses } from "./expenses.ts";
import { approvedTotals, ensureCodeFree, findCentre, toCostCentre } from "./records.ts";

export function costCentresRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(costCentres).orderBy(asc(costCentres.code));
    const totals = await approvedTotals(db);
    res.json(rows.map((row) => toCostCentre(row, totals.get(row.id) ?? 0)));
  });

  router.post("/", async (req, res) => {
    requireRole(requireCaller(req), ["finance"]);
    const input = parseInput(costCentreInput, req.body);
    await ensureCodeFree(db, input.code);
    const [row] = await db
      .insert(costCentres)
      .values({
        id: randomUUID(),
        code: input.code,
        name: input.name,
        budgetCents: toCents(input.budget),
      })
      .returning();
    res.status(201).json(toCostCentre(row, 0));
  });

  router.get("/:id", async (req, res) => {
    const row = await findCentre(db, req.params.id);
    const totals = await approvedTotals(db, row.id);
    res.json(toCostCentre(row, totals.get(row.id) ?? 0));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(requireCaller(req), ["finance"]);
    const row = await findCentre(db, req.params.id);
    const patch = parseInput(costCentrePatch, req.body);
    if (patch.code !== undefined) await ensureCodeFree(db, patch.code, row.id);
    const [updated] = await db
      .update(costCentres)
      .set({
        code: patch.code ?? row.code,
        name: patch.name ?? row.name,
        budgetCents: patch.budget === undefined ? row.budgetCents : toCents(patch.budget),
      })
      .where(eq(costCentres.id, row.id))
      .returning();
    const totals = await approvedTotals(db, row.id);
    res.json(toCostCentre(updated, totals.get(row.id) ?? 0));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(requireCaller(req), ["finance"]);
    const row = await findCentre(db, req.params.id);
    const [used] = await db
      .select({ id: expenses.id })
      .from(expenses)
      .where(eq(expenses.costCentreId, row.id))
      .limit(1);
    if (used) throw new HttpError(409, "A cost centre that has expenses cannot be removed");
    await db.delete(costCentres).where(eq(costCentres.id, row.id));
    res.status(204).end();
  });

  router.get("/:id/expenses", async (req, res) => {
    const centre = await findCentre(db, req.params.id);
    const q = parseExpenseQuery({ ...req.query, costCentreId: centre.id });
    res.json(await findExpenses(db, q, true));
  });

  return router;
}
