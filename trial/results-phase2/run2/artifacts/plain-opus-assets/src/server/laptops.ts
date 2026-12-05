import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, gte, ilike, isNull, lt, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops } from "../db/schema.ts";
import { laptopCreate, laptopPatch, type Laptop, type LaptopStatus } from "../shared/laptops.ts";
import { badRequest, conflict, notFound, param, parseBody, queryString, requireIt, serialized } from "./http.ts";
import { findPerson } from "./people.ts";

type LaptopRow = typeof laptops.$inferSelect;

export function toLaptop(r: LaptopRow): Laptop {
  return {
    id: r.id,
    serial: r.serial,
    model: r.model,
    purchasedOn: r.purchasedOn,
    warrantyEnds: r.warrantyEnds,
    assignedToId: r.assignedToId,
    status: r.status as LaptopStatus,
  };
}

const MAX_LAPTOPS = 2;

async function findLaptop(db: Db, id: string): Promise<LaptopRow | undefined> {
  const [row] = await db.select().from(laptops).where(eq(laptops.id, id));
  return row;
}

/** A person must exist (400) and have room for one more laptop (409). */
async function checkAssignee(db: Db, personId: string, exceptLaptopId?: string): Promise<void> {
  const person = await findPerson(db, personId);
  if (!person) throw badRequest("Assigned to: unknown person");
  const [held] = await db
    .select({ n: count() })
    .from(laptops)
    .where(
      and(eq(laptops.assignedToId, personId), exceptLaptopId ? ne(laptops.id, exceptLaptopId) : undefined),
    );
  if (Number(held?.n ?? 0) >= MAX_LAPTOPS) throw conflict("Nobody may have more than two laptops");
}

async function checkSerialFree(db: Db, serialKey: string, exceptId?: string): Promise<void> {
  const [taken] = await db
    .select({ id: laptops.id })
    .from(laptops)
    .where(and(eq(laptops.serialKey, serialKey), exceptId ? ne(laptops.id, exceptId) : undefined));
  if (taken) throw conflict("That serial number is already taken");
}

function intParam(raw: string | undefined, name: string, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw badRequest(`${name} must be a whole number`);
  const n = Number(raw);
  if (n < min) throw badRequest(`${name} must be at least ${min}`);
  return Math.min(n, max);
}

export function laptopsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const q = queryString(req, "q")?.trim();
    if (q) {
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(or(ilike(laptops.serial, pattern), ilike(laptops.model, pattern))!);
    }
    const status = queryString(req, "status");
    if (status) where.push(eq(laptops.status, status));
    const assignedToId = queryString(req, "assignedToId");
    if (assignedToId !== undefined && assignedToId !== "") {
      where.push(assignedToId === "null" ? isNull(laptops.assignedToId) : eq(laptops.assignedToId, assignedToId));
    }
    const from = queryString(req, "warrantyEnds.gte");
    if (from) where.push(gte(laptops.warrantyEnds, from));
    const to = queryString(req, "warrantyEnds.lt");
    if (to) where.push(lt(laptops.warrantyEnds, to));
    const limit = intParam(queryString(req, "limit"), "limit", 20, 1, 1000);
    const offset = intParam(queryString(req, "offset"), "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const condition = where.length > 0 ? and(...where) : undefined;
    const [total] = await db.select({ n: count() }).from(laptops).where(condition);
    const rows = await db
      .select()
      .from(laptops)
      .where(condition)
      .orderBy(asc(laptops.seq))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(toLaptop), total: Number(total?.n ?? 0) });
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(laptopCreate, req.body);
    const created = await serialized(async () => {
      const serialKey = input.serial.toLowerCase();
      const assignedToId = input.assignedToId ?? null;
      if (assignedToId) await checkAssignee(db, assignedToId);
      await checkSerialFree(db, serialKey);
      const [row] = await db
        .insert(laptops)
        .values({
          id: randomUUID(),
          serial: input.serial,
          serialKey,
          model: input.model,
          purchasedOn: input.purchasedOn,
          warrantyEnds: input.warrantyEnds,
          assignedToId,
          status: assignedToId ? "assigned" : "in-stock",
        })
        .returning();
      return row!;
    });
    res.status(201).json(toLaptop(created));
  });

  router.get("/:id", async (req, res) => {
    const row = await findLaptop(db, param(req, "id"));
    if (!row) throw notFound("Laptop");
    res.json(toLaptop(row));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    const updated = await serialized(async () => {
      const row = await findLaptop(db, id);
      if (!row) throw notFound("Laptop");
      const input = parseBody(laptopPatch, req.body);
      const purchasedOn = input.purchasedOn ?? row.purchasedOn;
      const warrantyEnds = input.warrantyEnds ?? row.warrantyEnds;
      if (warrantyEnds <= purchasedOn) throw badRequest("Warranty ends must be after the purchase date");
      if (row.status === "retired") throw conflict("A retired laptop is kept as it is");

      const changes: Partial<LaptopRow> = {};
      if (input.serial !== undefined) {
        const serialKey = input.serial.toLowerCase();
        await checkSerialFree(db, serialKey, id);
        changes.serial = input.serial;
        changes.serialKey = serialKey;
      }
      if (input.model !== undefined) changes.model = input.model;
      if (input.purchasedOn !== undefined) changes.purchasedOn = input.purchasedOn;
      if (input.warrantyEnds !== undefined) changes.warrantyEnds = input.warrantyEnds;
      if (input.assignedToId !== undefined && input.assignedToId !== row.assignedToId) {
        const next = input.assignedToId;
        if (next) {
          const person = await findPerson(db, next);
          if (!person) throw badRequest("Assigned to: unknown person");
        }
        if (row.status === "repair") throw conflict("A laptop in repair can't be given to anyone or taken back");
        if (next) {
          await checkAssignee(db, next, id);
          changes.assignedToId = next;
          changes.status = "assigned";
        } else {
          changes.assignedToId = null;
          changes.status = "in-stock";
        }
      }
      if (Object.keys(changes).length === 0) return row;
      const [saved] = await db.update(laptops).set(changes).where(eq(laptops.id, id)).returning();
      return saved!;
    });
    res.json(toLaptop(updated));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    await serialized(async () => {
      const row = await findLaptop(db, id);
      if (!row) throw notFound("Laptop");
      if (row.status !== "retired") throw conflict("Only a retired laptop can be deleted");
      await db.delete(laptops).where(eq(laptops.id, id));
    });
    res.status(204).end();
  });

  const move = (name: string, next: (row: LaptopRow) => LaptopStatus) => {
    router.post(`/:id/${name}`, async (req, res) => {
      requireIt(req);
      const id = param(req, "id");
      const saved = await serialized(async () => {
        const row = await findLaptop(db, id);
        if (!row) throw notFound("Laptop");
        const status = next(row);
        const [out] = await db.update(laptops).set({ status }).where(eq(laptops.id, id)).returning();
        return out!;
      });
      res.json(toLaptop(saved));
    });
  };

  move("repair", (row) => {
    if (row.status === "repair") throw conflict("This laptop is already in repair");
    if (row.status === "retired") throw conflict("A retired laptop can't go to repair");
    return "repair";
  });
  move("repaired", (row) => {
    if (row.status !== "repair") throw conflict("This laptop is not in repair");
    return row.assignedToId ? "assigned" : "in-stock";
  });
  move("retire", (row) => {
    if (row.status !== "in-stock") throw conflict("Only a laptop in stock can be retired");
    return "retired";
  });

  return router;
}
