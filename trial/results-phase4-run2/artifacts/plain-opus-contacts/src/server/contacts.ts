import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contacts } from "../db/contacts.ts";
import { contactInputSchema, contactListQuerySchema, type Contact } from "../shared/contacts.ts";
import { HttpError, zodMessage } from "./errors.ts";

function toContact(row: typeof contacts.$inferSelect): Contact {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone ?? null };
}

export function contactsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const query = {
      limit: typeof req.query.limit === "string" ? req.query.limit : req.query.limit === undefined ? undefined : "x",
      offset: typeof req.query.offset === "string" ? req.query.offset : req.query.offset === undefined ? undefined : "x",
    };
    const parsed = contactListQuerySchema.safeParse(query);
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const { limit, offset } = parsed.data;
    const rows = await db
      .select()
      .from(contacts)
      .orderBy(asc(sql`lower(${contacts.name})`), asc(contacts.name), asc(contacts.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(contacts);
    res.json({ items: rows.map(toContact), total: Number(total) });
  });

  router.post("/", async (req, res) => {
    const parsed = contactInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const [row] = await db
      .insert(contacts)
      .values({ id: randomUUID(), ...parsed.data })
      .returning();
    res.status(201).json(toContact(row));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(contacts).where(eq(contacts.id, req.params.id));
    if (!row) throw new HttpError(404, "Contact not found");
    res.json(toContact(row));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db.delete(contacts).where(eq(contacts.id, req.params.id)).returning();
    if (deleted.length === 0) throw new HttpError(404, "Contact not found");
    res.status(204).end();
  });

  return router;
}
