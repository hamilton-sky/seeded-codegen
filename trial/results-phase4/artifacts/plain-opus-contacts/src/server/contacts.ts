import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contacts } from "../db/contacts.ts";
import { contactInput, listQuery, type ContactPage } from "../shared/contacts.ts";
import { HttpError, zodMessage } from "./errors.ts";

export function contactsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const { limit, offset } = parsed.data;
    const items = await db
      .select()
      .from(contacts)
      .orderBy(asc(sql`lower(${contacts.name})`), asc(contacts.name), asc(contacts.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(contacts);
    const page: ContactPage = { items, total, limit, offset };
    res.json(page);
  });

  router.post("/", async (req, res) => {
    const parsed = contactInput.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const [row] = await db
      .insert(contacts)
      .values({ id: randomUUID(), ...parsed.data })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(contacts).where(eq(contacts.id, req.params.id));
    if (!row) throw new HttpError(404, "Contact not found");
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const [row] = await db.delete(contacts).where(eq(contacts.id, req.params.id)).returning();
    if (!row) throw new HttpError(404, "Contact not found");
    res.status(204).end();
  });

  return router;
}
