import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gte, ilike, lt, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { zodMessage } from "../shared/common.ts";
import {
  laptopCreateSchema,
  laptopQuerySchema,
  laptopUpdateSchema,
  MAX_LAPTOPS_PER_PERSON,
  warrantyMessage,
  type Laptop,
  type LaptopStatus,
} from "../shared/laptops.ts";
import { badRequest, conflict, notFound, param, parseBody, requireIt } from "./http.ts";

type LaptopDbRow = typeof laptops.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function laptopRow(row: LaptopDbRow): Laptop {
  return {
    id: row.id,
    serial: row.serial,
    model: row.model,
    purchasedOn: row.purchasedOn,
    warrantyEnds: row.warrantyEnds,
    assignedToId: row.assignedToId,
    status: row.status as LaptopStatus,
  };
}

async function findLaptop(db: Db | Tx, id: string): Promise<LaptopDbRow | undefined> {
  const [row] = await db.select().from(laptops).where(eq(laptops.id, id));
  return row;
}

async function checkSerialFree(db: Db | Tx, serialKey: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: laptops.id })
    .from(laptops)
    .where(exceptId ? and(eq(laptops.serialKey, serialKey), ne(laptops.id, exceptId)) : eq(laptops.serialKey, serialKey));
  if (taken) throw conflict("That serial number is already taken");
}

/** Checks that a laptop may go to this person: they exist and have room. */
async function checkRecipient(db: Db | Tx, personId: string, laptopId?: string) {
  const [person] = await db.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (!person) throw badRequest("assignedToId: unknown person");
  const where = laptopId
    ? and(eq(laptops.assignedToId, personId), ne(laptops.id, laptopId))
    : eq(laptops.assignedToId, personId);
  const [{ n }] = await db.select({ n: count() }).from(laptops).where(where);
  if (n >= MAX_LAPTOPS_PER_PERSON) throw conflict(`Nobody may have more than ${MAX_LAPTOPS_PER_PERSON} laptops`);
}

export function laptopsRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (req, res) => {
    const parsed = laptopQuerySchema.safeParse(req.query);
    if (!parsed.success) throw badRequest(zodMessage(parsed.error));
    const q = parsed.data;
    const conds: (SQL | undefined)[] = [];
    const term = q.q?.trim();
    if (term) {
      const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conds.push(or(ilike(laptops.serial, pattern), ilike(laptops.model, pattern)));
    }
    if (q.status) conds.push(eq(laptops.status, q.status));
    if (q.assignedToId) conds.push(eq(laptops.assignedToId, q.assignedToId));
    if (q["warrantyEnds.gte"]) conds.push(gte(laptops.warrantyEnds, q["warrantyEnds.gte"]));
    if (q["warrantyEnds.lt"]) conds.push(lt(laptops.warrantyEnds, q["warrantyEnds.lt"]));
    const where = conds.length ? and(...conds) : undefined;
    const [{ n }] = await db.select({ n: count() }).from(laptops).where(where);
    const rows = await db
      .select()
      .from(laptops)
      .where(where)
      .orderBy(asc(laptops.seq))
      .limit(q.limit)
      .offset(q.offset);
    res.json({ items: rows.map(laptopRow), total: n });
  });

  r.get("/:id", async (req, res) => {
    const row = await findLaptop(db, param(req, "id"));
    if (!row) throw notFound("Laptop not found");
    res.json(laptopRow(row));
  });

  r.post("/", requireIt, async (req, res) => {
    const input = parseBody(laptopCreateSchema, req.body);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      const serialKey = input.serial.toLowerCase();
      if (input.assignedToId) await checkRecipient(tx, input.assignedToId);
      await checkSerialFree(tx, serialKey);
      await tx.insert(laptops).values({
        id,
        serial: input.serial,
        serialKey,
        model: input.model,
        purchasedOn: input.purchasedOn,
        warrantyEnds: input.warrantyEnds,
        assignedToId: input.assignedToId ?? null,
        status: input.assignedToId ? "assigned" : "in-stock",
      });
    });
    res.status(201).json(laptopRow((await findLaptop(db, id))!));
  });

  r.patch("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    if (!(await findLaptop(db, id))) throw notFound("Laptop not found");
    const input = parseBody(laptopUpdateSchema, req.body);
    await db.transaction(async (tx) => {
      const current = (await findLaptop(tx, id))!;
      const purchasedOn = input.purchasedOn ?? current.purchasedOn;
      const warrantyEnds = input.warrantyEnds ?? current.warrantyEnds;
      if (!(warrantyEnds > purchasedOn)) throw badRequest(`warrantyEnds: ${warrantyMessage}`);
      if (input.assignedToId) {
        const [person] = await tx.select({ id: people.id }).from(people).where(eq(people.id, input.assignedToId));
        if (!person) throw badRequest("assignedToId: unknown person");
      }
      if (current.status === "retired") throw conflict("A retired laptop is kept as it is");

      const changes: Partial<typeof laptops.$inferInsert> = { purchasedOn, warrantyEnds };
      if (input.model !== undefined) changes.model = input.model;
      if (input.serial !== undefined) {
        const serialKey = input.serial.toLowerCase();
        await checkSerialFree(tx, serialKey, id);
        changes.serial = input.serial;
        changes.serialKey = serialKey;
      }
      if (input.assignedToId === null) {
        // Taking it back: to stock, or (if in repair) it returns to stock when repaired.
        changes.assignedToId = null;
        if (current.status === "assigned") changes.status = "in-stock";
      } else if (input.assignedToId !== undefined && input.assignedToId !== current.assignedToId) {
        if (current.status === "repair") throw conflict("A laptop in repair can't be given to anyone");
        await checkRecipient(tx, input.assignedToId, id);
        changes.assignedToId = input.assignedToId;
        changes.status = "assigned";
      }
      await tx.update(laptops).set(changes).where(eq(laptops.id, id));
    });
    res.json(laptopRow((await findLaptop(db, id))!));
  });

  r.post("/:id/:move", requireIt, async (req, res) => {
    const id = param(req, "id");
    const move = param(req, "move");
    if (!["repair", "repaired", "retire"].includes(move)) throw notFound(`Unknown move: ${move}`);
    const current = await findLaptop(db, id);
    if (!current) throw notFound("Laptop not found");
    let status: LaptopStatus;
    if (move === "repair") {
      if (current.status !== "in-stock" && current.status !== "assigned") {
        throw conflict(`A laptop that is ${current.status} can't be sent to repair`);
      }
      status = "repair";
    } else if (move === "repaired") {
      if (current.status !== "repair") throw conflict("This laptop is not in repair");
      status = current.assignedToId ? "assigned" : "in-stock";
    } else {
      if (current.status !== "in-stock") throw conflict("Only a laptop in stock can be retired");
      status = "retired";
    }
    await db.update(laptops).set({ status }).where(eq(laptops.id, id));
    res.json(laptopRow((await findLaptop(db, id))!));
  });

  r.delete("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    const current = await findLaptop(db, id);
    if (!current) throw notFound("Laptop not found");
    if (current.status !== "retired") throw conflict("Only a retired laptop can be deleted");
    await db.delete(laptops).where(eq(laptops.id, id));
    res.status(204).end();
  });

  return r;
}
