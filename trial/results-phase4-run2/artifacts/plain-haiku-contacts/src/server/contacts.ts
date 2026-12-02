import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { count, eq, sql } from "drizzle-orm";
import type { ZodError } from "zod";
import type { Db } from "../db/client.ts";
import { contacts } from "../db/schema.ts";
import { ContactInput, ContactListQuery, type Contact } from "../shared/contact.ts";

const DEFAULT_LIMIT = 20;

function badRequest(res: Response, error: ZodError) {
  const message = error.issues
    .map((issue) => `${issue.path.map(String).join(".") || "body"}: ${issue.message}`)
    .join("; ");
  return res.status(400).json({ error: `bad request: ${message}` });
}

function notFound(res: Response) {
  return res.status(404).json({ error: "not found" });
}

function toContact(row: { id: string; name: string; email: string; phone: string | null }): Contact {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone };
}

export function contactsRouter(db: Db): Router {
  const router = Router();

  // Sorted by name A to Z, ignoring case; paged with limit and offset.
  router.get("/", async (req, res) => {
    const query = ContactListQuery.safeParse(req.query);
    if (!query.success) return badRequest(res, query.error);
    const limit = query.data.limit ?? DEFAULT_LIMIT;
    const offset = query.data.offset ?? 0;

    const rows = await db
      .select()
      .from(contacts)
      .orderBy(sql`lower(${contacts.name})`, contacts.id)
      .limit(limit)
      .offset(offset);
    const [{ value: total }] = await db.select({ value: count() }).from(contacts);

    res.json({ items: rows.map(toContact), total });
  });

  router.post("/", async (req, res) => {
    const input = ContactInput.safeParse(req.body);
    if (!input.success) return badRequest(res, input.error);

    const [row] = await db
      .insert(contacts)
      .values({
        id: randomUUID(),
        name: input.data.name,
        email: input.data.email,
        phone: input.data.phone ?? null,
      })
      .returning();
    res.status(201).json(toContact(row));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(contacts).where(eq(contacts.id, req.params.id)).limit(1);
    if (!row) return notFound(res);
    res.json(toContact(row));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(contacts)
      .where(eq(contacts.id, req.params.id))
      .returning({ id: contacts.id });
    if (deleted.length === 0) return notFound(res);
    res.status(204).end();
  });

  return router;
}
