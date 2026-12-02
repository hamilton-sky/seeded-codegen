import express from "express";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { items } from "../db/schema.ts";
import {
  adjustItemSchema,
  createItemSchema,
  updateItemSchema,
  type Item,
} from "../shared/items.ts";
import { HttpError } from "./errors.ts";

type Row = typeof items.$inferSelect;

function toItem(row: Row): Item {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    quantity: row.quantity,
    archived: row.archived,
  };
}

// Checks a request body with a zod schema; a failure is a 400.
function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    throw new HttpError(400, `bad request: ${details}`);
  }
  return result.data as z.output<S>;
}

// True when the error (or its cause) is a PostgreSQL unique violation.
function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && typeof current === "object" && current !== null; depth++) {
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}

async function findOr404(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(items).where(eq(items.id, id));
  if (!row) throw new HttpError(404, "not found");
  return row;
}

export function itemsRouter(db: Db): express.Router {
  const router = express.Router();

  // List all items.
  router.get("/", async (_req, res) => {
    const rows = await db.select().from(items).orderBy(items.sku);
    res.status(200).json(rows.map(toItem));
  });

  // Add an item.
  router.post("/", async (req, res) => {
    const input = parseBody(createItemSchema, req.body);
    const sku = input.sku;
    const duplicate = await db.select({ id: items.id }).from(items).where(eq(items.sku, sku));
    if (duplicate.length > 0) {
      throw new HttpError(409, "conflict: an item with this sku already exists");
    }
    try {
      const [row] = await db
        .insert(items)
        .values({
          id: randomUUID(),
          sku,
          name: input.name,
          quantity: input.quantity ?? 0,
        })
        .returning();
      res.status(201).json(toItem(row));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new HttpError(409, "conflict: an item with this sku already exists");
      }
      throw err;
    }
  });

  // Look one item up.
  router.get("/:id", async (req, res) => {
    const row = await findOr404(db, req.params.id);
    res.status(200).json(toItem(row));
  });

  // Change an item's name or quantity. The sku is refused by the schema.
  const update = async (req: express.Request, res: express.Response) => {
    const input = parseBody(updateItemSchema, req.body);
    const current = await findOr404(db, req.params.id);

    const changes: { name?: string; quantity?: number } = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.quantity !== undefined) {
      if (current.archived) {
        throw new HttpError(409, "conflict: an archived item's stock cannot be changed");
      }
      changes.quantity = input.quantity;
    }
    if (Object.keys(changes).length === 0) {
      res.status(200).json(toItem(current));
      return;
    }
    const [row] = await db.update(items).set(changes).where(eq(items.id, current.id)).returning();
    res.status(200).json(toItem(row));
  };
  router.patch("/:id", update);
  router.put("/:id", update);

  // Delete an item.
  router.delete("/:id", async (req, res) => {
    const row = await findOr404(db, req.params.id);
    await db.delete(items).where(eq(items.id, row.id));
    res.status(204).end();
  });

  // Adjust the stock up or down by a whole number. The update only happens when the item
  // is not archived and the result stays at 0 or more, so the check and the change are one statement.
  router.post("/:id/adjust", async (req, res) => {
    const input = parseBody(adjustItemSchema, req.body);
    const id = req.params.id;
    const [row] = await db
      .update(items)
      .set({ quantity: sql`${items.quantity} + ${input.delta}` })
      .where(
        and(
          eq(items.id, id),
          eq(items.archived, false),
          sql`${items.quantity} + ${input.delta} >= 0`,
        ),
      )
      .returning();
    if (row) {
      res.status(200).json(toItem(row));
      return;
    }
    const current = await findOr404(db, id);
    if (current.archived) {
      throw new HttpError(409, "conflict: an archived item's stock cannot be adjusted");
    }
    throw new HttpError(409, "conflict: the stock cannot go below 0");
  });

  // Archive an item that is no longer stocked. Archiving twice is fine.
  router.post("/:id/archive", async (req, res) => {
    const current = await findOr404(db, req.params.id);
    if (current.archived) {
      res.status(200).json(toItem(current));
      return;
    }
    const [row] = await db
      .update(items)
      .set({ archived: true })
      .where(eq(items.id, current.id))
      .returning();
    res.status(200).json(toItem(row));
  });

  return router;
}
