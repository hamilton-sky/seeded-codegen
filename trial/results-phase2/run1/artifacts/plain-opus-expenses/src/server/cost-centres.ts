import { randomUUID } from "node:crypto";
import express from "express";
import type { Router } from "express";
import { and, asc, count, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { costCentres } from "../db/cost-centres.ts";
import { expenses } from "../db/expenses.ts";
import { toCents } from "../shared/common.ts";
import { costCentreCreateSchema, costCentreUpdateSchema } from "../shared/cost-centres.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";
import {
  approvedCentsByCentre,
  costCentreOr404,
  loadCostCentre,
  serializeCostCentre,
  serializeExpense,
} from "./serialize.ts";

async function ensureCodeFree(db: Db, code: string, exceptId?: string): Promise<void> {
  const where = exceptId ? and(eq(costCentres.code, code), ne(costCentres.id, exceptId)) : eq(costCentres.code, code);
  const [taken] = await db.select({ id: costCentres.id }).from(costCentres).where(where);
  if (taken) throw new HttpError(409, `The code ${code} is already taken`);
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export function costCentresRouter(db: Db): Router {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(costCentres).orderBy(asc(costCentres.code));
    const totals = await approvedCentsByCentre(db);
    res.json(rows.map((r) => serializeCostCentre(r, totals.get(r.id) ?? 0)));
  });

  router.post("/", async (req, res) => {
    requireRole(req, "finance");
    const body = parseBody(costCentreCreateSchema, req.body);
    await ensureCodeFree(db, body.code);
    const id = randomUUID();
    try {
      await db.insert(costCentres).values({ id, code: body.code, name: body.name, budgetCents: toCents(body.budget) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, `The code ${body.code} is already taken`);
      throw err;
    }
    res.status(201).json(await loadCostCentre(db, id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadCostCentre(db, req.params.id));
  });

  router.get("/:id/expenses", async (req, res) => {
    await costCentreOr404(db, req.params.id);
    const rows = await db
      .select()
      .from(expenses)
      .where(eq(expenses.costCentreId, req.params.id))
      .orderBy(asc(expenses.seq));
    res.json(rows.map(serializeExpense));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, "finance");
    const id = req.params.id;
    await costCentreOr404(db, id);
    const body = parseBody(costCentreUpdateSchema, req.body);
    if (body.code !== undefined) await ensureCodeFree(db, body.code, id);
    const patch: Partial<typeof costCentres.$inferInsert> = {};
    if (body.code !== undefined) patch.code = body.code;
    if (body.name !== undefined) patch.name = body.name;
    if (body.budget !== undefined) patch.budgetCents = toCents(body.budget);
    if (Object.keys(patch).length > 0) {
      try {
        await db.update(costCentres).set(patch).where(eq(costCentres.id, id));
      } catch (err) {
        if (isUniqueViolation(err)) throw new HttpError(409, `The code ${body.code} is already taken`);
        throw err;
      }
    }
    res.json(await loadCostCentre(db, id));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "finance");
    const id = req.params.id;
    await costCentreOr404(db, id);
    const [used] = await db.select({ n: count() }).from(expenses).where(eq(expenses.costCentreId, id));
    if ((used?.n ?? 0) > 0) {
      throw new HttpError(409, "This cost centre has expenses and cannot be removed");
    }
    await db.delete(costCentres).where(eq(costCentres.id, id));
    res.status(204).end();
  });

  return router;
}
