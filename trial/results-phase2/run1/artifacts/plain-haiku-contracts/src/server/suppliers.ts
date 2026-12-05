import { randomUUID } from "node:crypto";
import express from "express";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, suppliers } from "../db/schema.ts";
import { supplierFormSchema, supplierPatchSchema } from "../shared/suppliers.ts";
import { conflict, fieldsOf, invalid, pgErrorCode } from "./errors.ts";
import { contractOut, findSupplier, supplierOut, supplierStats } from "./serialize.ts";

export function suppliersRouter(db: Db) {
  const router = express.Router();

  async function nameTaken(name: string, exceptId?: string): Promise<boolean> {
    const where = exceptId
      ? and(eq(suppliers.name, name), ne(suppliers.id, exceptId))
      : eq(suppliers.name, name);
    const rows = await db.select({ id: suppliers.id }).from(suppliers).where(where).limit(1);
    return rows.length > 0;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
    const stats = await supplierStats(db);
    res.json(rows.map((r) => supplierOut(r, stats.get(r.id))));
  });

  router.post("/", async (req, res) => {
    const parsed = supplierFormSchema.safeParse(req.body);
    if (!parsed.success) throw invalid(fieldsOf(parsed.error.issues));
    const input = parsed.data;
    if (await nameTaken(input.name)) throw conflict("A supplier with this name already exists");
    try {
      const [row] = await db
        .insert(suppliers)
        .values({
          id: randomUUID(),
          name: input.name,
          website: input.website || null,
          phone: input.phone || null,
        })
        .returning();
      res.status(201).json(supplierOut(row, undefined));
    } catch (err) {
      if (pgErrorCode(err) === "23505") throw conflict("A supplier with this name already exists");
      throw err;
    }
  });

  router.get("/:id", async (req, res) => {
    const row = await findSupplier(db, req.params.id);
    const stats = await supplierStats(db);
    res.json(supplierOut(row, stats.get(row.id)));
  });

  router.get("/:id/contracts", async (req, res) => {
    await findSupplier(db, req.params.id);
    const rows = await db
      .select()
      .from(contracts)
      .where(eq(contracts.supplierId, req.params.id))
      .orderBy(asc(contracts.endDate), asc(contracts.id));
    res.json(rows.map(contractOut));
  });

  router.patch("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    const parsed = supplierPatchSchema.safeParse(req.body);
    if (!parsed.success) throw invalid(fieldsOf(parsed.error.issues));
    const patch = parsed.data;
    const merged = {
      name: patch.name ?? existing.name,
      website: patch.website !== undefined ? patch.website : existing.website,
      phone: patch.phone !== undefined ? patch.phone : existing.phone,
    };
    const full = supplierFormSchema.safeParse(merged);
    if (!full.success) throw invalid(fieldsOf(full.error.issues));
    if (full.data.name !== existing.name && (await nameTaken(full.data.name, existing.id))) {
      throw conflict("A supplier with this name already exists");
    }
    try {
      const [row] = await db
        .update(suppliers)
        .set({
          name: full.data.name,
          website: full.data.website || null,
          phone: full.data.phone || null,
        })
        .where(eq(suppliers.id, existing.id))
        .returning();
      const stats = await supplierStats(db);
      res.json(supplierOut(row, stats.get(row.id)));
    } catch (err) {
      if (pgErrorCode(err) === "23505") throw conflict("A supplier with this name already exists");
      throw err;
    }
  });

  router.delete("/:id", async (req, res) => {
    const existing = await findSupplier(db, req.params.id);
    const linked = await db
      .select({ id: contracts.id })
      .from(contracts)
      .where(eq(contracts.supplierId, existing.id))
      .limit(1);
    if (linked.length > 0) throw conflict("This supplier has contracts and cannot be deleted");
    try {
      await db.delete(suppliers).where(eq(suppliers.id, existing.id));
    } catch (err) {
      if (pgErrorCode(err) === "23503") throw conflict("This supplier has contracts and cannot be deleted");
      throw err;
    }
    res.status(204).end();
  });

  return router;
}
