import express from "express";
import { and, asc, count, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { isoDate, todayIso } from "../shared/dates.ts";
import { laptopInput, laptopPatch } from "../shared/laptops.ts";
import { ApiError, parseBody, queryInt, queryText, requireIt } from "./http.ts";
import { laptopView, type LaptopRow } from "./views.ts";

const PAGE_MAX = 100;

function checkDates(purchasedOn: string, warrantyEnds: string): void {
  if (purchasedOn > todayIso()) throw new ApiError(400, "the purchase date is in the future");
  if (warrantyEnds <= purchasedOn) throw new ApiError(400, "the warranty must end after the purchase");
}

export function laptopsRouter(db: Db): express.Router {
  const router = express.Router();

  async function findLaptop(id: string): Promise<LaptopRow> {
    const [row] = await db.select().from(laptops).where(eq(laptops.id, id));
    if (!row) throw new ApiError(404, "no such laptop");
    return row;
  }

  async function serialTaken(serial: string, exceptId?: string): Promise<boolean> {
    const rows = await db
      .select({ id: laptops.id })
      .from(laptops)
      .where(sql`upper(${laptops.serial}) = upper(${serial})`);
    return rows.some((r) => r.id !== exceptId);
  }

  // A person must exist and may hold at most two laptops.
  async function checkPerson(personId: string): Promise<void> {
    const [p] = await db.select({ id: people.id }).from(people).where(eq(people.id, personId));
    if (!p) throw new ApiError(400, "unknown person");
    const [{ n }] = await db
      .select({ n: count() })
      .from(laptops)
      .where(eq(laptops.assignedToId, personId));
    if (n >= 2) throw new ApiError(409, "a person may have at most two laptops");
  }

  router.get("/", async (req, res) => {
    const limit = queryInt(req.query.limit, 20, 1, PAGE_MAX, "limit");
    const offset = queryInt(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER, "offset");
    const conds: SQL[] = [];
    const q = queryText(req.query.q);
    if (q) {
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conds.push(sql`(${laptops.serial} ILIKE ${pattern} OR ${laptops.model} ILIKE ${pattern})`);
    }
    const status = queryText(req.query.status);
    if (status) conds.push(eq(laptops.status, status));
    const holder = queryText(req.query.assignedToId);
    if (holder) conds.push(eq(laptops.assignedToId, holder));
    const from = queryText(req.query["warrantyEnds.gte"]);
    if (from) conds.push(gte(laptops.warrantyEnds, parseBody(isoDate, from)));
    const to = queryText(req.query["warrantyEnds.lt"]);
    if (to) conds.push(lt(laptops.warrantyEnds, parseBody(isoDate, to)));

    const where = conds.length > 0 ? and(...conds) : undefined;
    const [{ n }] = await db.select({ n: count() }).from(laptops).where(where);
    const rows = await db
      .select()
      .from(laptops)
      .where(where)
      .orderBy(asc(laptops.seq))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map((r) => laptopView(r)), total: n });
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(laptopInput, req.body);
    checkDates(input.purchasedOn, input.warrantyEnds);
    if (await serialTaken(input.serial)) throw new ApiError(409, "serial already taken");
    const holder = input.assignedToId ?? null;
    if (holder) await checkPerson(holder);
    const id = randomUUID();
    await db.insert(laptops).values({
      id,
      serial: input.serial,
      model: input.model,
      purchasedOn: input.purchasedOn,
      warrantyEnds: input.warrantyEnds,
      assignedToId: holder,
      status: holder ? "assigned" : "in-stock",
    });
    res.status(201).json(laptopView(await findLaptop(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(laptopView(await findLaptop(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findLaptop(req.params.id);
    const input = parseBody(laptopPatch, req.body);
    if (cur.status === "retired") throw new ApiError(409, "a retired laptop is kept as it is");

    const purchasedOn = input.purchasedOn ?? cur.purchasedOn;
    const warrantyEnds = input.warrantyEnds ?? cur.warrantyEnds;
    checkDates(purchasedOn, warrantyEnds);
    if (input.serial !== undefined && (await serialTaken(input.serial, cur.id))) {
      throw new ApiError(409, "serial already taken");
    }

    const next = {
      serial: input.serial ?? cur.serial,
      model: input.model ?? cur.model,
      purchasedOn,
      warrantyEnds,
      assignedToId: cur.assignedToId,
      status: cur.status,
    };
    if (input.assignedToId !== undefined && input.assignedToId !== cur.assignedToId) {
      if (cur.status === "repair") throw new ApiError(409, "a laptop in repair can't be given to anyone");
      if (input.assignedToId === null) {
        next.assignedToId = null;
        next.status = "in-stock";
      } else {
        await checkPerson(input.assignedToId);
        next.assignedToId = input.assignedToId;
        next.status = "assigned";
      }
    }

    await db.update(laptops).set(next).where(eq(laptops.id, cur.id));
    res.json(laptopView(await findLaptop(cur.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findLaptop(req.params.id);
    if (cur.status !== "retired") throw new ApiError(409, "only a retired laptop can be deleted");
    await db.delete(laptops).where(eq(laptops.id, cur.id));
    res.status(204).end();
  });

  // Moves: POST /laptops/<id>/repair, /repaired, /retire
  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move;
    if (move !== "repair" && move !== "repaired" && move !== "retire") {
      throw new ApiError(404, "no such route");
    }
    requireIt(req);
    const cur = await findLaptop(req.params.id);
    let status: string;
    if (move === "repair") {
      if (cur.status !== "in-stock" && cur.status !== "assigned") {
        throw new ApiError(409, "only a laptop in stock or with someone can go to repair");
      }
      status = "repair";
    } else if (move === "repaired") {
      if (cur.status !== "repair") throw new ApiError(409, "only a laptop in repair can come back");
      // It goes back to whoever had it, or to stock.
      status = cur.assignedToId ? "assigned" : "in-stock";
    } else {
      if (cur.status !== "in-stock") throw new ApiError(409, "only a laptop in stock can be retired");
      status = "retired";
    }
    await db.update(laptops).set({ status }).where(eq(laptops.id, cur.id));
    res.json(laptopView(await findLaptop(cur.id)));
  });

  return router;
}
