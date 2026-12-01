import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Database } from "../db/client.ts";
import { items, type ItemRow } from "../db/items.ts";
import {
  firstIssueMessage,
  itemAdjustSchema,
  itemCreateSchema,
  itemUpdateSchema,
  type Item,
} from "../shared/items.ts";
import { badRequest, conflict, notFound } from "./errors.ts";

function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    quantity: row.quantity,
    archived: row.archived,
  };
}

function parseBody<S extends z.ZodType>(schema: S, req: Request): z.infer<S> {
  const body: unknown = req.body ?? {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(firstIssueMessage(result.error));
  return result.data;
}

function isUniqueViolation(error: unknown): boolean {
  let e: unknown = error;
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    if ((e as { code?: unknown }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

const ITEM_NOT_FOUND = "Item not found";

export function itemsRouter(db: Database): Router {
  const router = Router();

  async function find(id: string): Promise<ItemRow> {
    const [row] = await db.select().from(items).where(eq(items.id, id));
    if (!row) throw notFound(ITEM_NOT_FOUND);
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(items).orderBy(asc(items.createdAt), asc(items.sku));
    res.json(rows.map(toItem));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(itemCreateSchema, req);
    const [existing] = await db.select({ id: items.id }).from(items).where(eq(items.sku, input.sku));
    if (existing) throw conflict(`An item with SKU "${input.sku}" already exists`);
    try {
      const [row] = await db
        .insert(items)
        .values({ id: randomUUID(), sku: input.sku, name: input.name, quantity: input.quantity ?? 0 })
        .returning();
      res.status(201).json(toItem(row!));
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict(`An item with SKU "${input.sku}" already exists`);
      throw error;
    }
  });

  router.get("/:id", async (req, res) => {
    res.json(toItem(await find(req.params.id)));
  });

  async function update(req: Request<{ id: string }>): Promise<Item> {
    const current = await find(req.params.id);
    const body: unknown = req.body;
    if (body && typeof body === "object" && !Array.isArray(body) && "sku" in body) {
      const sku = (body as { sku: unknown }).sku;
      if (typeof sku !== "string" || sku.trim() !== current.sku) {
        throw badRequest("The SKU cannot be changed");
      }
    }
    const input = parseBody(itemUpdateSchema, req);
    const changes: Partial<ItemRow> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.quantity !== undefined) changes.quantity = input.quantity;
    if (Object.keys(changes).length === 0) return toItem(current);
    const [row] = await db.update(items).set(changes).where(eq(items.id, current.id)).returning();
    if (!row) throw notFound(ITEM_NOT_FOUND);
    return toItem(row);
  }

  router.patch("/:id", async (req, res) => {
    res.json(await update(req));
  });
  router.put("/:id", async (req, res) => {
    res.json(await update(req));
  });

  router.delete("/:id", async (req, res) => {
    const [row] = await db.delete(items).where(eq(items.id, req.params.id)).returning();
    if (!row) throw notFound(ITEM_NOT_FOUND);
    res.status(204).end();
  });

  router.post("/:id/adjust", async (req, res) => {
    const current = await find(req.params.id);
    const { amount } = parseBody(itemAdjustSchema, req);
    if (current.archived) throw conflict("An archived item's stock cannot be adjusted");
    let row: ItemRow | undefined;
    try {
      [row] = await db
        .update(items)
        .set({ quantity: sql`${items.quantity} + ${amount}` })
        .where(
          and(
            eq(items.id, current.id),
            eq(items.archived, false),
            gte(sql`${items.quantity}::bigint + ${amount}`, 0),
          ),
        )
        .returning();
    } catch (error) {
      const code = (error as { code?: unknown; cause?: { code?: unknown } }).code ??
        (error as { cause?: { code?: unknown } }).cause?.code;
      if (code === "22003") throw badRequest("The resulting quantity is too large");
      throw error;
    }
    if (!row) {
      const latest = await find(current.id);
      if (latest.archived) throw conflict("An archived item's stock cannot be adjusted");
      throw conflict(`Stock cannot go below 0 (currently ${latest.quantity})`);
    }
    res.json(toItem(row));
  });

  router.post("/:id/archive", async (req, res) => {
    await find(req.params.id);
    const [row] = await db
      .update(items)
      .set({ archived: true })
      .where(eq(items.id, req.params.id))
      .returning();
    if (!row) throw notFound(ITEM_NOT_FOUND);
    res.json(toItem(row));
  });

  return router;
}
