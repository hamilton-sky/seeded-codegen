import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq, inArray, and, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, suppliers } from "../db/schema.ts";
import { supplierCreateSchema, supplierUpdateSchema } from "../shared/suppliers.ts";
import { conflict, notFound, parseBody } from "./errors.ts";
import { toContract, toSupplier } from "./serialize.ts";

type Stats = { contractCount: number; activeCents: number };

export async function supplierStats(db: Db, ids?: string[]): Promise<Map<string, Stats>> {
  const rows = await db
    .select({
      supplierId: contracts.supplierId,
      contractCount: sql<number>`count(*)::int`,
      activeCents: sql<number>`coalesce(sum(case when ${contracts.status} = 'active' then ${contracts.annualValueCents} else 0 end), 0)::bigint`,
    })
    .from(contracts)
    .where(ids ? inArray(contracts.supplierId, ids) : undefined)
    .groupBy(contracts.supplierId);
  return new Map(rows.map((r) => [r.supplierId, { contractCount: Number(r.contractCount), activeCents: Number(r.activeCents) }]));
}

async function findSupplier(db: Db, id: string) {
  const [row] = await db.select().from(suppliers).where(eq(suppliers.id, id));
  if (!row) throw notFound(`Supplier ${id} not found`);
  return row;
}

async function assertNameFree(db: Db, name: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(exceptId ? and(eq(suppliers.name, name), ne(suppliers.id, exceptId)) : eq(suppliers.name, name));
  if (taken) throw conflict(`A supplier named "${name}" already exists`);
}

export function suppliersRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
    const stats = await supplierStats(db);
    res.json(rows.map((row) => toSupplier(row, stats.get(row.id))));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(supplierCreateSchema, req);
    await assertNameFree(db, input.name);
    const [row] = await db
      .insert(suppliers)
      .values({ id: randomUUID(), name: input.name, website: input.website ?? null, phone: input.phone ?? null })
      .returning();
    res.status(201).json(toSupplier(row!));
  });

  router.get("/:id", async (req, res) => {
    const row = await findSupplier(db, req.params.id);
    const stats = await supplierStats(db, [row.id]);
    res.json(toSupplier(row, stats.get(row.id)));
  });

  router.get("/:id/contracts", async (req, res) => {
    const row = await findSupplier(db, req.params.id);
    const rows = await db
      .select()
      .from(contracts)
      .where(eq(contracts.supplierId, row.id))
      .orderBy(asc(contracts.endDate), asc(contracts.reference));
    res.json(rows.map((c) => toContract(c, row.name)));
  });

  router.patch("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    const input = parseBody(supplierUpdateSchema, req);
    const changes: Partial<typeof suppliers.$inferInsert> = {};
    if (input.name !== undefined) {
      await assertNameFree(db, input.name, existing.id);
      changes.name = input.name;
    }
    if (input.website !== undefined) changes.website = input.website;
    if (input.phone !== undefined) changes.phone = input.phone;
    const [row] = Object.keys(changes).length
      ? await db.update(suppliers).set(changes).where(eq(suppliers.id, existing.id)).returning()
      : [existing];
    const stats = await supplierStats(db, [existing.id]);
    res.json(toSupplier(row!, stats.get(existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    const stats = await supplierStats(db, [existing.id]);
    const count = stats.get(existing.id)?.contractCount ?? 0;
    if (count > 0) throw conflict(`This supplier has ${count} contract${count === 1 ? "" : "s"} and can't be removed`);
    await db.delete(suppliers).where(eq(suppliers.id, existing.id));
    res.status(204).end();
  });

  return router;
}
