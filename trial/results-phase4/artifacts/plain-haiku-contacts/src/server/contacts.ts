import { randomUUID } from "node:crypto";
import express, { type Response, type Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contacts } from "../db/schema.ts";
import {
  contactInputSchema,
  listQuerySchema,
  type Contact,
} from "../shared/contacts.ts";

function toContact(row: { id: string; name: string; email: string; phone: string | null }): Contact {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone };
}

function badRequest(res: Response, message: string | undefined): void {
  res.status(400).json({ error: `bad request: ${message ?? "invalid input"}` });
}

function notFound(res: Response): void {
  res.status(404).json({ error: "not found" });
}

export function contactsRouter(db: Db): Router {
  const router = express.Router();

  // List, sorted by name A to Z ignoring case, then by id so pages never shuffle.
  router.get("/", async (req, res) => {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) {
      badRequest(res, query.error.issues[0]?.message);
      return;
    }
    const { limit, offset } = query.data;

    const [counted] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(contacts);
    const rows = await db
      .select()
      .from(contacts)
      .orderBy(sql`lower(${contacts.name})`, asc(contacts.id))
      .limit(limit)
      .offset(offset);

    res.json({
      items: rows.map(toContact),
      total: counted?.total ?? 0,
      limit,
      offset,
    });
  });

  router.post("/", async (req, res) => {
    const parsed = contactInputSchema.safeParse(req.body);
    if (!parsed.success) {
      badRequest(res, parsed.error.issues[0]?.message);
      return;
    }
    const [row] = await db
      .insert(contacts)
      .values({
        id: randomUUID(),
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone || null,
      })
      .returning();
    if (!row) {
      throw new Error("insert returned no row");
    }
    res.status(201).json(toContact(row));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, req.params.id))
      .limit(1);
    if (!row) {
      notFound(res);
      return;
    }
    res.json(toContact(row));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(contacts)
      .where(eq(contacts.id, req.params.id))
      .returning({ id: contacts.id });
    if (deleted.length === 0) {
      notFound(res);
      return;
    }
    res.status(204).end();
  });

  return router;
}
