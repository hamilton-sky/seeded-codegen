import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SHIFT_STATUSES, checkShiftTimes, shiftCreate, shiftUpdate } from "../shared/shifts.ts";
import { zonedDateTime } from "../shared/time.ts";
import { badRequest, conflict, coordinator, notFound, parse } from "./http.ts";
import { confirmedCounts, findShift, listShifts, loadShift, signupView } from "./store.ts";

const intParam = z.coerce.number().int();

function query(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (Array.isArray(v)) return typeof v[0] === "string" ? v[0] : undefined;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

function timeParam(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const r = zonedDateTime.safeParse(value);
  if (!r.success) throw badRequest(`${name} must be a date-time with a time zone`);
  return Date.parse(r.data);
}

function numberParam(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const r = intParam.safeParse(value);
  if (!r.success) throw badRequest(`${name} must be a whole number`);
  return r.data;
}

export function shiftsRouter(db: Db): Router {
  const router = Router();

  async function mustFind(id: string) {
    const row = await findShift(db, id);
    if (!row) throw notFound(`No shift with id ${id}`);
    return row;
  }

  router.get("/", async (req, res) => {
    const status = query(req, "status");
    if (status !== undefined && !(SHIFT_STATUSES as readonly string[]).includes(status)) {
      throw badRequest(`status must be one of ${SHIFT_STATUSES.join(", ")}`);
    }
    const gte = timeParam("startsAt.gte", query(req, "startsAt.gte"));
    const lt = timeParam("startsAt.lt", query(req, "startsAt.lt"));
    const spotsMin = numberParam("spotsLeft.gte", query(req, "spotsLeft.gte"));
    const spotsMax = numberParam("spotsLeft.lte", query(req, "spotsLeft.lte"));
    const all = await listShifts(db);
    res.json(
      all.filter((s) => {
        const t = Date.parse(s.startsAt);
        if (status !== undefined && s.status !== status) return false;
        if (gte !== undefined && t < gte) return false;
        if (lt !== undefined && t >= lt) return false;
        if (spotsMin !== undefined && s.spotsLeft < spotsMin) return false;
        if (spotsMax !== undefined && s.spotsLeft > spotsMax) return false;
        return true;
      }),
    );
  });

  router.post("/", async (req, res) => {
    coordinator(req);
    const input = parse(shiftCreate, req.body);
    const [row] = await db
      .insert(shifts)
      .values({
        id: randomUUID(),
        title: input.title,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        cap: input.cap,
        status: "open",
      })
      .returning();
    res.status(201).json(await loadShift(db, row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadShift(db, await mustFind(req.params.id)));
  });

  router.get("/:id/signups", async (req, res) => {
    await mustFind(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.shiftId, req.params.id)).orderBy(asc(signups.createdAt));
    res.json(rows.map(signupView));
  });

  router.patch("/:id", async (req, res) => {
    coordinator(req);
    const row = await mustFind(req.params.id);
    const input = parse(shiftUpdate, req.body);
    const result = await db.transaction(async (tx) => {
      const current = (await findShift(tx, row.id))!;
      if (current.status === "cancelled") throw conflict("A cancelled shift is kept as it is and can't be changed");
      const filled = (await confirmedCounts(tx, [current.id])).get(current.id) ?? 0;
      const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
      const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : current.endsAt;
      const timesChanged =
        startsAt.getTime() !== current.startsAt.getTime() || endsAt.getTime() !== current.endsAt.getTime();
      const problem = checkShiftTimes(startsAt.toISOString(), endsAt.toISOString());
      if (problem) throw badRequest(problem.message);
      if (startsAt.getTime() !== current.startsAt.getTime() && startsAt.getTime() < Date.now()) {
        throw badRequest("A shift can't be moved to start in the past");
      }
      if (timesChanged && filled > 0) throw conflict("Someone has signed up, so this shift's times can't change");
      if (input.cap !== undefined && input.cap < filled) {
        throw conflict(`${filled} people have signed up, so the cap can't be less than ${filled}`);
      }
      const [updated] = await tx
        .update(shifts)
        .set({
          title: input.title ?? current.title,
          startsAt,
          endsAt,
          cap: input.cap ?? current.cap,
        })
        .where(eq(shifts.id, current.id))
        .returning();
      return updated!;
    });
    res.json(await loadShift(db, result));
  });

  router.post("/:id/cancel", async (req, res) => {
    coordinator(req);
    const row = await mustFind(req.params.id);
    const updated = await db.transaction(async (tx) => {
      const current = (await findShift(tx, row.id))!;
      if (current.status === "cancelled") throw conflict("This shift is already cancelled");
      await tx
        .update(signups)
        .set({ status: "cancelled" })
        .where(and(eq(signups.shiftId, current.id), eq(signups.status, "confirmed")));
      const [u] = await tx.update(shifts).set({ status: "cancelled" }).where(eq(shifts.id, current.id)).returning();
      return u!;
    });
    res.json(await loadShift(db, updated));
  });

  router.delete("/:id", async (req, res) => {
    coordinator(req);
    const row = await mustFind(req.params.id);
    await db.transaction(async (tx) => {
      const filled = (await confirmedCounts(tx, [row.id])).get(row.id) ?? 0;
      if (filled > 0) throw conflict("This shift has sign-ups and can't be removed; cancel it instead");
      if (row.status === "cancelled") throw conflict("A cancelled shift is kept as it is and can't be removed");
      await tx.delete(signups).where(eq(signups.shiftId, row.id));
      await tx.delete(shifts).where(eq(shifts.id, row.id));
    });
    res.status(204).end();
  });

  return router;
}
