import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, count, eq } from "drizzle-orm";
import { appointments, practitioners } from "../db/schema.ts";
import { practitionerInput, practitionerPatch } from "../shared/practitioners.ts";
import type { AppContext } from "./context.ts";
import { HttpError, listPage, requireRole } from "./http.ts";

type Row = typeof practitioners.$inferSelect;

export function toPractitioner(row: Row) {
  return { id: row.id, fullName: row.fullName, specialty: row.specialty, phone: row.phone };
}

export function practitionersRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  async function findOr404(id: string): Promise<Row> {
    const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
    if (!row) throw new HttpError(404, "No practitioner with that id");
    return row;
  }

  router.get("/", async (req, res) => {
    const { limit, offset } = listPage(req);
    const items = await db
      .select()
      .from(practitioners)
      .orderBy(asc(practitioners.fullName), asc(practitioners.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(practitioners);
    res.json({ items: items.map(toPractitioner), total });
  });

  router.get("/:id", async (req, res) => {
    res.json(toPractitioner(await findOr404(req.params.id)));
  });

  router.post("/", async (req, res) => {
    requireRole(req, ["manager"]);
    const body = practitionerInput.parse(req.body ?? {});
    const [row] = await db.insert(practitioners).values({ id: randomUUID(), ...body }).returning();
    res.status(201).json(toPractitioner(row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const id = req.params.id;
    const body = practitionerPatch.parse(req.body ?? {});
    const row = await ctx.lock(async () => {
      const current = await findOr404(id);
      if (Object.keys(body).length === 0) return current;
      const [updated] = await db.update(practitioners).set(body).where(eq(practitioners.id, id)).returning();
      return updated;
    });
    res.json(toPractitioner(row));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const id = req.params.id;
    await ctx.lock(async () => {
      await findOr404(id);
      const [{ n }] = await db.select({ n: count() }).from(appointments).where(eq(appointments.practitionerId, id));
      if (n > 0) throw new HttpError(409, "This practitioner has appointments and cannot be removed");
      await db.delete(practitioners).where(eq(practitioners.id, id));
    });
    res.status(204).end();
  });

  return router;
}
