import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { and, eq, gte, ilike, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { laptopCreate, laptopQuery, laptopUpdate } from "../shared/laptops.ts";
import { today } from "../shared/rules.ts";
import { HttpError, idParam, parse, requireIt } from "./http.ts";
import { loadLaptop } from "./views.ts";

function checkDates(purchasedOn: string, warrantyEnds: string): void {
  if (purchasedOn > today()) throw new HttpError(400, "purchasedOn cannot be in the future");
  if (warrantyEnds <= purchasedOn) throw new HttpError(400, "warrantyEnds must be after purchasedOn");
}

async function assertSerialFree(db: Db, serial: string, exceptId?: string): Promise<void> {
  const [hit] = await db
    .select({ id: laptops.id })
    .from(laptops)
    .where(and(sql`lower(${laptops.serial}) = lower(${serial})`, exceptId ? ne(laptops.id, exceptId) : undefined));
  if (hit) throw new HttpError(409, "serial already taken");
}

/** A person may hold at most two laptops; the person must exist. */
async function assertCanHold(db: Db, personId: string, exceptLaptopId: string | null): Promise<void> {
  const [p] = await db.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (!p) throw new HttpError(400, "assignedToId: unknown person");
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(laptops)
    .where(and(eq(laptops.assignedToId, personId), exceptLaptopId ? ne(laptops.id, exceptLaptopId) : undefined));
  if (n >= 2) throw new HttpError(409, "a person may have at most two laptops");
}

async function mustLaptop(db: Db, id: string) {
  const row = await loadLaptop(db, id);
  if (!row) throw new HttpError(404, "no such laptop");
  return row;
}

function listConditions(q: z.infer<typeof laptopQuery>): SQL[] {
  const conds: SQL[] = [];
  if (q.q) {
    const pat = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const either = or(ilike(laptops.serial, pat), ilike(laptops.model, pat));
    if (either) conds.push(either);
  }
  if (q.status) conds.push(eq(laptops.status, q.status));
  if (q.assignedToId === "null") conds.push(isNull(laptops.assignedToId));
  else if (q.assignedToId) conds.push(eq(laptops.assignedToId, q.assignedToId));
  const gteDate = q["warrantyEnds.gte"];
  const ltDate = q["warrantyEnds.lt"];
  if (gteDate) conds.push(gte(laptops.warrantyEnds, gteDate));
  if (ltDate) conds.push(lt(laptops.warrantyEnds, ltDate));
  return conds;
}

export function laptopsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const q = parse(laptopQuery, req.query);
    const where = and(...listConditions(q));
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(laptops).where(where);
    const items = await db
      .select()
      .from(laptops)
      .where(where)
      .orderBy(laptops.serial, laptops.id)
      .limit(q.limit ?? 20)
      .offset(q.offset ?? 0);
    res.json({ items, total: n });
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const body = parse(laptopCreate, req.body ?? {});
    checkDates(body.purchasedOn, body.warrantyEnds);
    await assertSerialFree(db, body.serial);
    const holder = body.assignedToId ?? null;
    if (holder) await assertCanHold(db, holder, null);
    const id = randomUUID();
    await db.insert(laptops).values({
      id,
      serial: body.serial,
      model: body.model,
      purchasedOn: body.purchasedOn,
      warrantyEnds: body.warrantyEnds,
      assignedToId: holder,
      status: holder ? "assigned" : "in-stock",
    });
    res.status(201).json(await loadLaptop(db, id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await mustLaptop(db, idParam(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLaptop(db, id);
    const body = parse(laptopUpdate, req.body ?? {});
    if (cur.status === "retired") throw new HttpError(409, "a retired laptop cannot be changed");

    const serial = body.serial ?? cur.serial;
    const model = body.model ?? cur.model;
    const purchasedOn = body.purchasedOn ?? cur.purchasedOn;
    const warrantyEnds = body.warrantyEnds ?? cur.warrantyEnds;
    checkDates(purchasedOn, warrantyEnds);
    if (serial.toLowerCase() !== cur.serial.toLowerCase()) await assertSerialFree(db, serial, id);

    let holder = cur.assignedToId;
    let status = cur.status;
    if (body.assignedToId !== undefined && body.assignedToId !== cur.assignedToId) {
      if (cur.status === "repair") throw new HttpError(409, "a laptop in repair cannot be given out or taken back");
      if (body.assignedToId === null) {
        holder = null;
        status = "in-stock";
      } else {
        await assertCanHold(db, body.assignedToId, id);
        holder = body.assignedToId;
        status = "assigned";
      }
    }

    await db
      .update(laptops)
      .set({ serial, model, purchasedOn, warrantyEnds, assignedToId: holder, status })
      .where(eq(laptops.id, id));
    res.json(await loadLaptop(db, id));
  });

  router.post("/:id/repair", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLaptop(db, id);
    if (cur.status !== "in-stock" && cur.status !== "assigned") {
      throw new HttpError(409, "only a laptop in stock or with someone can go to repair");
    }
    // The holder, if any, stays on the row so the laptop goes back to them.
    await db.update(laptops).set({ status: "repair" }).where(eq(laptops.id, id));
    res.json(await loadLaptop(db, id));
  });

  router.post("/:id/repaired", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLaptop(db, id);
    if (cur.status !== "repair") throw new HttpError(409, "only a laptop in repair can come back from repair");
    const status = cur.assignedToId ? "assigned" : "in-stock";
    await db.update(laptops).set({ status }).where(eq(laptops.id, id));
    res.json(await loadLaptop(db, id));
  });

  router.post("/:id/retire", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLaptop(db, id);
    if (cur.status !== "in-stock") throw new HttpError(409, "only a laptop in stock can be retired");
    await db.update(laptops).set({ status: "retired" }).where(eq(laptops.id, id));
    res.json(await loadLaptop(db, id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLaptop(db, id);
    if (cur.status !== "retired") throw new HttpError(409, "only a retired laptop can be deleted");
    await db.delete(laptops).where(eq(laptops.id, id));
    res.status(204).end();
  });

  return router;
}
