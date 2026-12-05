import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, ilike, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { isoDate, todayIso } from "../shared/common.ts";
import { laptopInput, laptopPatch, laptopStatusSchema } from "../shared/laptops.ts";
import { ApiError, parseWith, requireIt } from "./http.ts";
import { laptopColumns } from "./views.ts";

const MAX_PER_PERSON = 2;

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function pageNumber(raw: unknown, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined) return fallback;
  const text = parseWith(z.string().regex(/^\d+$/, `${name} must be a whole number`), raw);
  const value = Number(text);
  if (value < min || value > max) throw new ApiError(400, `${name} is out of range`);
  return value;
}

function checkDates(purchasedOn: string, warrantyEnds: string): void {
  if (purchasedOn > todayIso()) throw new ApiError(400, "purchasedOn: can't be in the future");
  if (warrantyEnds <= purchasedOn) {
    throw new ApiError(400, "warrantyEnds: must be after the purchase date");
  }
}

export function laptopsRouter(db: Db): Router {
  const router = Router();

  async function loadRaw(id: string) {
    const [row] = await db
      .select({ ...laptopColumns, serialKey: laptops.serialKey })
      .from(laptops)
      .where(eq(laptops.id, id));
    if (!row) throw new ApiError(404, "no such laptop");
    return row;
  }

  async function view(id: string) {
    const [row] = await db.select(laptopColumns).from(laptops).where(eq(laptops.id, id));
    if (!row) throw new ApiError(404, "no such laptop");
    return row;
  }

  async function requirePerson(id: string): Promise<void> {
    const rows = await db.select({ id: people.id }).from(people).where(eq(people.id, id));
    if (rows.length === 0) throw new ApiError(400, "assignedToId: no such person");
  }

  async function holdsCount(personId: string): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(laptops)
      .where(eq(laptops.assignedToId, personId));
    return Number(row?.n ?? 0);
  }

  async function serialTaken(key: string, exceptId?: string): Promise<boolean> {
    const rows = await db
      .select({ id: laptops.id })
      .from(laptops)
      .where(and(eq(laptops.serialKey, key), exceptId ? ne(laptops.id, exceptId) : undefined));
    return rows.length > 0;
  }

  router.get("/", async (req, res) => {
    const q = parseWith(z.string().optional(), req.query.q);
    const status = parseWith(laptopStatusSchema.optional(), req.query.status);
    const assignedToId = parseWith(z.string().min(1).optional(), req.query.assignedToId);
    const fromDate = parseWith(isoDate.optional(), req.query["warrantyEnds.gte"]);
    const toDate = parseWith(isoDate.optional(), req.query["warrantyEnds.lt"]);
    const limit = pageNumber(req.query.limit, 20, 1, 200, "limit");
    const offset = pageNumber(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER, "offset");

    const conds: (SQL | undefined)[] = [];
    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      conds.push(or(ilike(laptops.serial, pattern), ilike(laptops.model, pattern)));
    }
    if (status) conds.push(eq(laptops.status, status));
    if (assignedToId) conds.push(eq(laptops.assignedToId, assignedToId));
    if (fromDate) conds.push(gte(laptops.warrantyEnds, fromDate));
    if (toDate) conds.push(lt(laptops.warrantyEnds, toDate));
    const where = and(...conds);

    const [items, [counted]] = await Promise.all([
      db
        .select(laptopColumns)
        .from(laptops)
        .where(where)
        .orderBy(asc(laptops.serialKey), asc(laptops.id))
        .limit(limit)
        .offset(offset),
      db.select({ n: sql<number>`count(*)::int` }).from(laptops).where(where),
    ]);
    res.json({ items, total: Number(counted?.n ?? 0) });
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseWith(laptopInput, req.body ?? {});
    checkDates(input.purchasedOn, input.warrantyEnds);
    const holder = input.assignedToId ?? null;
    if (holder) {
      await requirePerson(holder);
      if ((await holdsCount(holder)) >= MAX_PER_PERSON) {
        throw new ApiError(409, "that person already has two laptops");
      }
    }
    const key = input.serial.toUpperCase();
    if (await serialTaken(key)) throw new ApiError(409, "that serial is already in use");
    const id = randomUUID();
    await db.insert(laptops).values({
      id,
      serial: input.serial,
      serialKey: key,
      model: input.model,
      purchasedOn: input.purchasedOn,
      warrantyEnds: input.warrantyEnds,
      assignedToId: holder,
      status: holder ? "assigned" : "in-stock",
    });
    res.status(201).json(await view(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await view(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    const current = await loadRaw(id);
    const input = parseWith(laptopPatch, req.body ?? {});
    if (current.status === "retired") {
      throw new ApiError(409, "a retired laptop can't be changed");
    }

    if (input.purchasedOn !== undefined || input.warrantyEnds !== undefined) {
      checkDates(input.purchasedOn ?? current.purchasedOn, input.warrantyEnds ?? current.warrantyEnds);
    }

    const set: Partial<typeof laptops.$inferInsert> = {};
    if (input.serial !== undefined) {
      const key = input.serial.toUpperCase();
      if (key !== current.serialKey && (await serialTaken(key))) {
        throw new ApiError(409, "that serial is already in use");
      }
      set.serial = input.serial;
      set.serialKey = key;
    }
    if (input.model !== undefined) set.model = input.model;
    if (input.purchasedOn !== undefined) set.purchasedOn = input.purchasedOn;
    if (input.warrantyEnds !== undefined) set.warrantyEnds = input.warrantyEnds;

    if (input.assignedToId !== undefined && input.assignedToId !== current.assignedToId) {
      const target = input.assignedToId;
      if (current.status === "repair") {
        throw new ApiError(409, "a laptop in repair can't be given or taken back");
      }
      if (target === null) {
        set.assignedToId = null;
        set.status = "in-stock";
      } else {
        if (current.assignedToId) {
          throw new ApiError(409, "take the laptop back before giving it to someone else");
        }
        await requirePerson(target);
        if ((await holdsCount(target)) >= MAX_PER_PERSON) {
          throw new ApiError(409, "that person already has two laptops");
        }
        set.assignedToId = target;
        set.status = "assigned";
      }
    }

    if (Object.keys(set).length > 0) {
      await db.update(laptops).set(set).where(eq(laptops.id, id));
    }
    res.json(await view(id));
  });

  router.post("/:id/repair", async (req, res) => {
    requireIt(req);
    const current = await loadRaw(req.params.id);
    if (current.status !== "in-stock" && current.status !== "assigned") {
      throw new ApiError(409, "only a laptop in stock or with someone can go to repair");
    }
    await db.update(laptops).set({ status: "repair" }).where(eq(laptops.id, current.id));
    res.json(await view(current.id));
  });

  router.post("/:id/repaired", async (req, res) => {
    requireIt(req);
    const current = await loadRaw(req.params.id);
    if (current.status !== "repair") {
      throw new ApiError(409, "only a laptop in repair can come back from repair");
    }
    const status = current.assignedToId ? "assigned" : "in-stock";
    await db.update(laptops).set({ status }).where(eq(laptops.id, current.id));
    res.json(await view(current.id));
  });

  router.post("/:id/retire", async (req, res) => {
    requireIt(req);
    const current = await loadRaw(req.params.id);
    if (current.status !== "in-stock") {
      throw new ApiError(409, "only a laptop in stock can be retired");
    }
    await db.update(laptops).set({ status: "retired" }).where(eq(laptops.id, current.id));
    res.json(await view(current.id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const current = await loadRaw(req.params.id);
    if (current.status !== "retired") {
      throw new ApiError(409, "only a retired laptop can be deleted");
    }
    await db.delete(laptops).where(eq(laptops.id, current.id));
    res.status(204).end();
  });

  return router;
}
