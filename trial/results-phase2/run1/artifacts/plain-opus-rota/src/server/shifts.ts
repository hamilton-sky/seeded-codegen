import { Router, type Request } from "express";
import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SHIFT_STATUSES, shiftCreate, shiftTimeProblem, shiftUpdate } from "../shared/shifts.ts";
import { isZonedDateTime, toUtc } from "../shared/time.ts";
import { filledOf, findShift, shiftOut, shiftsOut } from "./data.ts";
import { badRequest, conflict, exclusive, notFound, parseBody, requireCoordinator } from "./http.ts";
import { listSignups } from "./signups.ts";

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key];
  if (v === undefined) return undefined;
  const s = Array.isArray(v) ? String(v[v.length - 1]) : String(v);
  return s.trim() === "" ? undefined : s.trim();
}

function queryTime(req: Request, key: string): number | undefined {
  const v = queryString(req, key);
  if (v === undefined) return undefined;
  if (!isZonedDateTime(v)) throw badRequest(`${key} must be a date-time with a time zone`);
  return Date.parse(v);
}

export function shiftsRouter(db: Db): Router {
  const router = Router();

  async function one(id: string) {
    const row = await findShift(db, id);
    if (!row) throw notFound(`Shift ${id} not found`);
    return row;
  }

  router.get("/", async (req, res) => {
    const status = queryString(req, "status");
    if (status !== undefined && !SHIFT_STATUSES.includes(status as never)) {
      throw badRequest(`status must be one of ${SHIFT_STATUSES.join(", ")}`);
    }
    const gte = queryTime(req, "startsAt.gte");
    const lt = queryTime(req, "startsAt.lt");
    const spotsRaw = queryString(req, "spotsLeft.gte");
    let spots: number | undefined;
    if (spotsRaw !== undefined) {
      if (!/^-?\d+$/.test(spotsRaw)) throw badRequest("spotsLeft.gte must be a whole number");
      spots = Number(spotsRaw);
    }
    const rows = await db
      .select()
      .from(shifts)
      .where(status ? eq(shifts.status, status) : undefined)
      .orderBy(asc(shifts.startsAt), asc(shifts.createdAt));
    const out = (await shiftsOut(db, rows)).filter((s) => {
      const start = Date.parse(s.startsAt);
      if (gte !== undefined && start < gte) return false;
      if (lt !== undefined && start >= lt) return false;
      if (spots !== undefined && s.spotsLeft < spots) return false;
      return true;
    });
    res.json(out);
  });

  router.post("/", async (req, res) => {
    requireCoordinator(req);
    const body = parseBody(shiftCreate, req.body);
    const [row] = await db
      .insert(shifts)
      .values({
        id: randomUUID(),
        title: body.title,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
        cap: body.cap,
        status: "open",
      })
      .returning();
    res.status(201).json(shiftOut(row!, 0));
  });

  router.get("/:id", async (req, res) => {
    const [out] = await shiftsOut(db, [await one(req.params.id)]);
    res.json(out);
  });

  router.get("/:id/signups", async (req, res) => {
    await one(req.params.id);
    res.json(await listSignups(db, { shiftId: req.params.id }));
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    await one(req.params.id);
    const body = parseBody(shiftUpdate, req.body);
    const updated = await exclusive(async () => {
      const current = await one(req.params.id);
      if (current.status === "cancelled") throw conflict("A cancelled shift is kept as it is");
      const startsAt = body.startsAt ?? toUtc(current.startsAt);
      const endsAt = body.endsAt ?? toUtc(current.endsAt);
      const startMoved = Date.parse(startsAt) !== current.startsAt.getTime();
      const endMoved = Date.parse(endsAt) !== current.endsAt.getTime();
      const problem = shiftTimeProblem(startsAt, endsAt, startMoved);
      if (problem) throw badRequest(problem.message);
      const filled = await filledOf(db, current.id);
      if (filled > 0 && (startMoved || endMoved)) {
        throw conflict("Someone has signed up, so this shift's times can't change");
      }
      if (body.cap !== undefined && body.cap < filled) {
        throw conflict(`${filled} people have signed up, so the cap can't be less than ${filled}`);
      }
      const [row] = await db
        .update(shifts)
        .set({
          title: body.title ?? current.title,
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          cap: body.cap ?? current.cap,
        })
        .where(eq(shifts.id, current.id))
        .returning();
      return shiftOut(row!, filled);
    });
    res.json(updated);
  });

  router.post("/:id/cancel", async (req, res) => {
    requireCoordinator(req);
    await one(req.params.id);
    const out = await exclusive(async () => {
      const current = await one(req.params.id);
      if (current.status === "cancelled") throw conflict("This shift is already cancelled");
      await db
        .update(signups)
        .set({ status: "cancelled" })
        .where(and(eq(signups.shiftId, current.id), eq(signups.status, "confirmed")));
      const [row] = await db.update(shifts).set({ status: "cancelled" }).where(eq(shifts.id, current.id)).returning();
      return shiftOut(row!, 0);
    });
    res.json(out);
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    await one(req.params.id);
    await exclusive(async () => {
      if ((await filledOf(db, req.params.id)) > 0) {
        throw conflict("This shift has sign-ups, so it can't be removed; cancel it instead");
      }
      await db.delete(signups).where(eq(signups.shiftId, req.params.id));
      await db.delete(shifts).where(eq(shifts.id, req.params.id));
    });
    res.status(204).end();
  });

  return router;
}
