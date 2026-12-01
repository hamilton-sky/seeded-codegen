import express from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { items } from "../db/schema.ts";
import {
  adjustItemSchema,
  createItemSchema,
  MAX_QUANTITY,
  updateItemSchema,
  type ItemView,
} from "../shared/items.ts";
import { badRequest, badRequestFrom, conflict, notFound } from "./errors.ts";

type Row = typeof items.$inferSelect;

function toView(row: Row): ItemView {
  return { id: row.id, sku: row.sku, name: row.name, quantity: row.quantity, archived: row.archived };
}

async function findRow(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(items).where(eq(items.id, id)).limit(1);
  if (!row) throw notFound();
  return row;
}

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  const cause = (err as { cause?: unknown }).cause;
  if (code === "23505") return true;
  return typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === "23505";
}

export function itemsRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(items).orderBy(asc(items.sku));
    res.json(rows.map(toView));
  });

  router.post("/", async (req, res) => {
    const parsed = createItemSchema.safeParse(req.body);
    if (!parsed.success) throw badRequestFrom(parsed.error);
    const { sku, name, quantity } = parsed.data;

    const [duplicate] = await db.select({ id: items.id }).from(items).where(eq(items.sku, sku)).limit(1);
    if (duplicate) throw conflict("sku already exists");

    try {
      const [row] = await db
        .insert(items)
        .values({ id: randomUUID(), sku, name, quantity: quantity ?? 0 })
        .returning();
      if (!row) throw new Error("insert returned no row");
      res.status(201).json(toView(row));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("sku already exists");
      throw err;
    }
  });

  router.get("/:id", async (req, res) => {
    res.json(toView(await findRow(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const body: unknown = req.body;
    if (typeof body === "object" && body !== null && "sku" in body) {
      throw badRequest("sku cannot be changed");
    }
    const parsed = updateItemSchema.safeParse(body);
    if (!parsed.success) throw badRequestFrom(parsed.error);

    const changes: { name?: string; quantity?: number } = {};
    if (parsed.data.name !== undefined) changes.name = parsed.data.name;
    if (parsed.data.quantity !== undefined) changes.quantity = parsed.data.quantity;
    if (Object.keys(changes).length === 0) {
      res.json(toView(await findRow(db, req.params.id)));
      return;
    }

    const [row] = await db.update(items).set(changes).where(eq(items.id, req.params.id)).returning();
    if (!row) throw notFound();
    res.json(toView(row));
  });

  router.delete("/:id", async (req, res) => {
    const row = await findRow(db, req.params.id);
    await db.delete(items).where(eq(items.id, row.id));
    res.json(toView(row));
  });

  // Counter action: changes the stock by a whole number. The update is conditional, so the
  // check and the change happen in one statement.
  router.post("/:id/adjust", async (req, res) => {
    const parsed = adjustItemSchema.safeParse(req.body);
    if (!parsed.success) throw badRequestFrom(parsed.error);
    const { amount } = parsed.data;
    const id = req.params.id;

    const updated = await db
      .update(items)
      .set({ quantity: sql`${items.quantity} + ${amount}` })
      .where(
        and(
          eq(items.id, id),
          eq(items.archived, false),
          sql`${items.quantity} + ${amount} >= 0`,
          sql`${items.quantity} + ${amount} <= ${MAX_QUANTITY}`,
        ),
      )
      .returning();
    const [row] = updated;
    if (row) {
      res.json(toView(row));
      return;
    }

    const current = await findRow(db, id);
    if (current.archived) throw conflict("item is archived; its stock cannot be adjusted");
    if (current.quantity + amount < 0) throw conflict("stock would go below 0");
    throw conflict("quantity is out of range");
  });

  router.post("/:id/archive", async (req, res) => {
    const current = await findRow(db, req.params.id);
    if (current.archived) {
      res.json(toView(current));
      return;
    }
    const [row] = await db.update(items).set({ archived: true }).where(eq(items.id, current.id)).returning();
    if (!row) throw notFound();
    res.json(toView(row));
  });

  return router;
}
