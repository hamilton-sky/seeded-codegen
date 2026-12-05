import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, suppliers } from "../db/schema.ts";
import { supplierCreateSchema, supplierUpdateSchema, type Supplier } from "../shared/suppliers.ts";
import { conflict, HttpError, notFound, parse } from "./errors.ts";
import { listContracts } from "./contracts.ts";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export function supplierQuery(db: Db) {
  return db
    .select({
      id: suppliers.id,
      name: suppliers.name,
      website: suppliers.website,
      phone: suppliers.phone,
      contractCount: sql<number>`(select count(*)::int from ${contracts} c where c.supplier_id = "suppliers"."id")`,
      activeCents: sql<string>`(select coalesce(sum(c.annual_value_cents), 0)::text from ${contracts} c where c.supplier_id = "suppliers"."id" and c.status = 'active')`,
    })
    .from(suppliers);
}

type SupplierRow = Awaited<ReturnType<ReturnType<typeof supplierQuery>["execute"]>>[number];

function toApi(row: SupplierRow): Supplier {
  return {
    id: row.id,
    name: row.name,
    website: row.website,
    phone: row.phone,
    contractCount: Number(row.contractCount),
    activeValue: Number(row.activeCents) / 100,
  };
}

export async function findSupplier(db: Db, id: string): Promise<Supplier | undefined> {
  const [row] = await supplierQuery(db).where(eq(suppliers.id, id));
  return row ? toApi(row) : undefined;
}

async function nameTaken(db: Db, name: string, exceptId?: string) {
  const rows = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(sql`lower(${suppliers.name}) = lower(${name})`);
  return rows.some((r) => r.id !== exceptId);
}

const taken = (name: string) => new HttpError(409, `A supplier named "${name}" already exists`);

export function suppliersRouter(db: Db) {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await supplierQuery(db).orderBy(asc(sql`lower(${suppliers.name})`));
    res.json(rows.map(toApi));
  });

  router.post("/", async (req, res) => {
    const input = parse(supplierCreateSchema, req.body);
    if (await nameTaken(db, input.name)) throw taken(input.name);
    const id = randomUUID();
    try {
      await db.insert(suppliers).values({ id, name: input.name, website: input.website ?? null, phone: input.phone ?? null });
    } catch (err) {
      if (isUniqueViolation(err)) throw taken(input.name);
      throw err;
    }
    res.status(201).json(await findSupplier(db, id));
  });

  router.get("/:id", async (req, res) => {
    const supplier = await findSupplier(db, req.params.id);
    if (!supplier) throw notFound("Supplier");
    res.json(supplier);
  });

  router.get("/:id/contracts", async (req, res) => {
    const supplier = await findSupplier(db, req.params.id);
    if (!supplier) throw notFound("Supplier");
    const page = await listContracts(db, { supplierId: supplier.id, limit: 10_000 });
    res.json(page.items);
  });

  router.patch("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    if (!existing) throw notFound("Supplier");
    const input = parse(supplierUpdateSchema, req.body);
    if (input.name !== undefined && (await nameTaken(db, input.name, existing.id))) throw taken(input.name);
    const changes: Partial<typeof suppliers.$inferInsert> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.website !== undefined) changes.website = input.website;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (Object.keys(changes).length) {
      try {
        await db.update(suppliers).set(changes).where(eq(suppliers.id, existing.id));
      } catch (err) {
        if (isUniqueViolation(err)) throw taken(input.name ?? existing.name);
        throw err;
      }
    }
    res.json(await findSupplier(db, existing.id));
  });

  router.delete("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    if (!existing) throw notFound("Supplier");
    if (existing.contractCount > 0) {
      throw conflict(`${existing.name} has ${existing.contractCount} contract(s) and cannot be removed`);
    }
    await db.delete(suppliers).where(eq(suppliers.id, existing.id));
    res.status(204).end();
  });

  return router;
}
