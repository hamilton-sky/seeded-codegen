import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, count, eq, gte, ilike, isNull, lt, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops } from "../db/schema.ts";
import { isRealDate } from "../shared/common.ts";
import { laptopCreate, laptopUpdate, type Laptop, type LaptopStatus } from "../shared/laptops.ts";
import { badRequest, conflict, notFound, parseBody, requireIt } from "./http.ts";
import { MAX_LAPTOPS, findLaptop, findPerson, laptopColumns, laptopsHeld } from "./queries.ts";

function queryText(req: Request, key: string): string | undefined {
  const v = req.query[key];
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function queryInt(req: Request, key: string, fallback: number, min: number, max: number): number {
  const v = queryText(req, key);
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v)) throw badRequest(`${key} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw badRequest(`${key} must be ${min} to ${max}`);
  return n;
}

function queryDate(req: Request, key: string): string | undefined {
  const v = queryText(req, key);
  if (v !== undefined && !isRealDate(v)) throw badRequest(`${key} must be a date as YYYY-MM-DD`);
  return v;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function laptopsRouter(db: Db): Router {
  const router = Router();

  async function serialTaken(serial: string, except?: string) {
    const key = serial.toUpperCase();
    const where = except ? and(eq(laptops.serialKey, key), ne(laptops.id, except)) : eq(laptops.serialKey, key);
    const [row] = await db.select({ id: laptops.id }).from(laptops).where(where);
    return Boolean(row);
  }

  /** Checks that a laptop may go to this person; a bad id is 400, a third laptop 409. */
  async function checkHolder(personId: string, laptopId?: string) {
    const person = await findPerson(db, personId);
    if (!person) throw badRequest("Person not found: assignedToId must be a person's id");
    if ((await laptopsHeld(db, personId, laptopId)) >= MAX_LAPTOPS) {
      throw conflict(`${person.fullName} already has ${MAX_LAPTOPS} laptops`);
    }
  }

  async function loadOr404(id: string): Promise<Laptop> {
    const row = await findLaptop(db, id);
    if (!row) throw notFound("Laptop");
    return row;
  }

  router.get("/", async (req, res) => {
    const limit = queryInt(req, "limit", 20, 0, 500);
    const offset = queryInt(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const conditions: SQL[] = [];
    const q = queryText(req, "q");
    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      conditions.push(or(ilike(laptops.serial, pattern), ilike(laptops.model, pattern))!);
    }
    const status = queryText(req, "status");
    if (status) conditions.push(eq(laptops.status, status));
    const assignedToId = queryText(req, "assignedToId");
    if (assignedToId) {
      conditions.push(assignedToId === "null" ? isNull(laptops.assignedToId) : eq(laptops.assignedToId, assignedToId));
    }
    const from = queryDate(req, "warrantyEnds.gte");
    if (from) conditions.push(gte(laptops.warrantyEnds, from));
    const to = queryDate(req, "warrantyEnds.lt");
    if (to) conditions.push(lt(laptops.warrantyEnds, to));
    const where = conditions.length ? and(...conditions) : undefined;

    const [totalRow] = await db.select({ n: count() }).from(laptops).where(where);
    const items = await db
      .select(laptopColumns)
      .from(laptops)
      .where(where)
      .orderBy(asc(laptops.serialKey), asc(laptops.id))
      .limit(limit)
      .offset(offset);
    res.json({ items, total: totalRow?.n ?? 0 });
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(laptopCreate, req.body);
    if (await serialTaken(input.serial)) throw conflict(`A laptop with serial ${input.serial} already exists`);
    const holder = input.assignedToId ?? null;
    if (holder) await checkHolder(holder);
    const id = randomUUID();
    await db.insert(laptops).values({
      id,
      serial: input.serial,
      serialKey: input.serial.toUpperCase(),
      model: input.model,
      purchasedOn: input.purchasedOn,
      warrantyEnds: input.warrantyEnds,
      assignedToId: holder,
      status: holder ? "assigned" : "in-stock",
    });
    res.status(201).json(await findLaptop(db, id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadOr404(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const existing = await loadOr404(req.params.id);
    const input = parseBody(laptopUpdate, req.body);
    // The whole laptop after the change must still hold together (warranty after purchase).
    const merged = {
      serial: input.serial ?? existing.serial,
      model: input.model ?? existing.model,
      purchasedOn: input.purchasedOn ?? existing.purchasedOn,
      warrantyEnds: input.warrantyEnds ?? existing.warrantyEnds,
    };
    parseBody(laptopCreate, merged);
    if (existing.status === "retired") throw conflict("A retired laptop is kept as it is and can't be changed");
    if (input.serial !== undefined && (await serialTaken(input.serial, existing.id))) {
      throw conflict(`A laptop with serial ${input.serial} already exists`);
    }

    let assignedToId = existing.assignedToId;
    let status: LaptopStatus = existing.status;
    if (input.assignedToId !== undefined) {
      const next = input.assignedToId;
      if (next === null) {
        // Taking it back: to stock, or (in repair) it returns to stock when it comes back.
        assignedToId = null;
        if (status === "assigned") status = "in-stock";
      } else if (next !== existing.assignedToId || status !== "assigned") {
        if (status === "repair") throw conflict("A laptop in repair can't be given to anyone");
        await checkHolder(next, existing.id);
        assignedToId = next;
        status = "assigned";
      }
    }

    await db
      .update(laptops)
      .set({ ...merged, serialKey: merged.serial.toUpperCase(), assignedToId, status })
      .where(eq(laptops.id, existing.id));
    res.json(await findLaptop(db, existing.id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const existing = await loadOr404(req.params.id);
    if (existing.status !== "retired") throw conflict("Only a retired laptop can be deleted; retire it first");
    await db.delete(laptops).where(eq(laptops.id, existing.id));
    res.status(204).end();
  });

  async function move(req: Request, update: (l: Laptop) => Partial<Laptop>) {
    requireIt(req);
    const existing = await loadOr404(String(req.params.id));
    await db.update(laptops).set(update(existing)).where(eq(laptops.id, existing.id));
    return findLaptop(db, existing.id);
  }

  router.post("/:id/repair", async (req, res) => {
    res.json(
      await move(req, (l) => {
        if (l.status !== "in-stock" && l.status !== "assigned") {
          throw conflict(`A laptop that is ${l.status} can't be sent to repair`);
        }
        return { status: "repair" };
      }),
    );
  });

  router.post("/:id/repaired", async (req, res) => {
    res.json(
      await move(req, (l) => {
        if (l.status !== "repair") throw conflict("Only a laptop in repair can come back from repair");
        return { status: l.assignedToId ? "assigned" : "in-stock" };
      }),
    );
  });

  router.post("/:id/retire", async (req, res) => {
    res.json(
      await move(req, (l) => {
        if (l.status !== "in-stock") throw conflict("Only a laptop in stock can be retired");
        return { status: "retired", assignedToId: null };
      }),
    );
  });

  return router;
}
