import { Router } from "express";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { contracts, suppliers } from "../db/schema.ts";
import { supplierCreateSchema, supplierUpdateSchema, type Supplier } from "../shared/suppliers.ts";
import { conflict, notFound, parseOr400, parseQueryOr400 } from "./errors.ts";
import { DEFAULT_LIMIT, pageQuerySchema } from "./pagination.ts";
import { contractSelection, toContract } from "./contracts.ts";

const supplierSelection = {
  id: suppliers.id,
  name: suppliers.name,
  website: suppliers.website,
  phone: suppliers.phone,
  contractCount: sql<number>`(select count(*)::int from contracts c where c.supplier_id = "suppliers"."id")`,
  activeCents: sql<number>`(select coalesce(sum(c.annual_value_cents), 0)::double precision from contracts c where c.supplier_id = "suppliers"."id" and c.status = 'active')`,
};

type SupplierSelected = {
  id: string;
  name: string;
  website: string | null;
  phone: string | null;
  contractCount: number;
  activeCents: number;
};

function toSupplier(row: SupplierSelected): Supplier {
  return {
    id: row.id,
    name: row.name,
    website: row.website,
    phone: row.phone,
    contractCount: Number(row.contractCount),
    activeValue: Math.round(Number(row.activeCents)) / 100,
  };
}

export function suppliersRouter(db: Db): Router {
  const router = Router();

  async function load(id: string): Promise<Supplier> {
    const [row] = await db.select(supplierSelection).from(suppliers).where(eq(suppliers.id, id));
    if (!row) throw notFound("Supplier");
    return toSupplier(row);
  }

  async function assertNameFree(name: string, exceptId?: string) {
    const where = exceptId ? and(eq(suppliers.name, name), ne(suppliers.id, exceptId)) : eq(suppliers.name, name);
    const [taken] = await db.select({ id: suppliers.id }).from(suppliers).where(where);
    if (taken) throw conflict(`A supplier named "${name}" already exists`);
  }

  router.get("/", async (req, res) => {
    const { limit = DEFAULT_LIMIT, offset = 0 } = parseQueryOr400(pageQuerySchema, req.query);
    const [{ total }] = await db.select({ total: count() }).from(suppliers);
    const rows = await db
      .select(supplierSelection)
      .from(suppliers)
      .orderBy(asc(suppliers.name), asc(suppliers.id))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(toSupplier), total: Number(total) });
  });

  router.post("/", async (req, res) => {
    const input = parseOr400(supplierCreateSchema, req.body);
    await assertNameFree(input.name);
    const id = randomUUID();
    await db.insert(suppliers).values({
      id,
      name: input.name,
      website: input.website ?? null,
      phone: input.phone ?? null,
    });
    res.status(201).json(await load(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  router.get("/:id/contracts", async (req, res) => {
    await load(req.params.id);
    const rows = await db
      .select(contractSelection)
      .from(contracts)
      .innerJoin(suppliers, eq(contracts.supplierId, suppliers.id))
      .where(eq(contracts.supplierId, req.params.id))
      .orderBy(asc(contracts.endDate), asc(contracts.reference));
    res.json({ items: rows.map(toContract), total: rows.length });
  });

  router.patch("/:id", async (req, res) => {
    await load(req.params.id);
    const input = parseOr400(supplierUpdateSchema, req.body);
    if (input.name !== undefined) await assertNameFree(input.name, req.params.id);
    const changes: Partial<typeof suppliers.$inferInsert> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.website !== undefined) changes.website = input.website;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (Object.keys(changes).length > 0) {
      await db.update(suppliers).set(changes).where(eq(suppliers.id, req.params.id));
    }
    res.json(await load(req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    const supplier = await load(req.params.id);
    if (supplier.contractCount > 0) {
      throw conflict(`${supplier.name} has ${supplier.contractCount} contract(s) and cannot be removed`);
    }
    await db.delete(suppliers).where(eq(suppliers.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
