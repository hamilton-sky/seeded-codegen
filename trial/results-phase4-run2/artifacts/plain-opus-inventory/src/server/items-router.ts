import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Database } from "../db/client.ts";
import { items } from "../db/items.ts";
import {
  issueMessage,
  itemAdjustSchema,
  itemCreateSchema,
  itemUpdateSchema,
} from "../shared/items.ts";
import { badRequest, conflict, isUniqueViolation, notFound } from "./errors.ts";

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(issueMessage(result.error));
  return result.data;
}

export function itemsRouter(db: Database) {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(items).where(eq(items.id, id));
    if (!row) throw notFound("Item not found");
    return row;
  }

  async function skuTaken(sku: string) {
    const [row] = await db.select({ id: items.id }).from(items).where(eq(items.sku, sku));
    return Boolean(row);
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(items).orderBy(asc(items.sku));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    const input = parse(itemCreateSchema, req.body);
    if (await skuTaken(input.sku)) throw conflict(`An item with SKU ${input.sku} already exists`);
    try {
      const [row] = await db
        .insert(items)
        .values({ id: randomUUID(), sku: input.sku, name: input.name, quantity: input.quantity ?? 0 })
        .returning();
      res.status(201).json(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(`An item with SKU ${input.sku} already exists`);
      throw err;
    }
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  async function update(id: string, body: unknown) {
    const input = parse(itemUpdateSchema, body);
    const current = await find(id);
    if (input.sku !== undefined && input.sku !== current.sku) {
      throw badRequest("The SKU cannot be changed");
    }
    const changes: { name?: string; quantity?: number } = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.quantity !== undefined) changes.quantity = input.quantity;
    if (Object.keys(changes).length === 0) return current;
    const [row] = await db.update(items).set(changes).where(eq(items.id, id)).returning();
    if (!row) throw notFound("Item not found");
    return row;
  }

  router.patch("/:id", async (req, res) => {
    res.json(await update(req.params.id, req.body));
  });
  router.put("/:id", async (req, res) => {
    res.json(await update(req.params.id, req.body));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db.delete(items).where(eq(items.id, req.params.id)).returning({ id: items.id });
    if (deleted.length === 0) throw notFound("Item not found");
    res.status(204).end();
  });

  router.post("/:id/adjust", async (req, res) => {
    const current = await find(req.params.id);
    const { delta } = parse(itemAdjustSchema, req.body);
    if (current.archived) throw conflict("An archived item's stock cannot be adjusted");
    const [row] = await db
      .update(items)
      .set({ quantity: sql`${items.quantity} + ${delta}` })
      .where(
        and(
          eq(items.id, current.id),
          eq(items.archived, false),
          gte(sql`${items.quantity} + ${delta}`, 0),
        ),
      )
      .returning();
    if (!row) {
      const latest = await find(current.id);
      if (latest.archived) throw conflict("An archived item's stock cannot be adjusted");
      throw conflict("Stock cannot go below 0");
    }
    res.json(row);
  });

  router.post("/:id/archive", async (req, res) => {
    await find(req.params.id);
    const [row] = await db
      .update(items)
      .set({ archived: true })
      .where(eq(items.id, req.params.id))
      .returning();
    if (!row) throw notFound("Item not found");
    res.json(row);
  });

  return router;
}
