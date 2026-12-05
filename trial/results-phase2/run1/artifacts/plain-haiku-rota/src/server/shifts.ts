import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { isoDateTime, shiftTimeError } from "../shared/common.ts";
import { SHIFT_STATUSES, shiftCreate, shiftPatch, type ShiftStatus } from "../shared/shift.ts";
import {
  badRequest,
  conflict,
  notFound,
  parseBody,
  queryString,
  requireCoordinator,
} from "./http.ts";
import { confirmedCount, filledCounts, shiftView, signupView, type ShiftRow } from "./views.ts";

function parseTimeParam(value: string | undefined, name: string): Date | undefined {
  if (value === undefined) return undefined;
  const parsed = isoDateTime.safeParse(value);
  if (!parsed.success) throw badRequest(`${name} must be a date-time with a zone, such as 2031-05-03T09:00:00Z`);
  return parsed.data;
}

export function shiftsRouter(db: Db): Router {
  const router = Router();

  async function findShift(id: string): Promise<ShiftRow> {
    const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
    if (!row) throw notFound("shift not found");
    return row;
  }

  async function viewOf(row: ShiftRow) {
    return shiftView(row, await confirmedCount(db, row.id));
  }

  router.get("/", async (req, res) => {
    const status = queryString(req.query.status, "status");
    if (status !== undefined && !(SHIFT_STATUSES as readonly string[]).includes(status)) {
      throw badRequest("status must be open or cancelled");
    }
    const from = parseTimeParam(queryString(req.query["startsAt.gte"], "startsAt.gte"), "startsAt.gte");
    const before = parseTimeParam(queryString(req.query["startsAt.lt"], "startsAt.lt"), "startsAt.lt");
    const spots = queryString(req.query["spotsLeft.gte"], "spotsLeft.gte");
    if (spots !== undefined && !/^\d+$/.test(spots)) throw badRequest("spotsLeft.gte must be a whole number");

    const conditions = [];
    if (status !== undefined) conditions.push(eq(shifts.status, status));
    if (from) conditions.push(gte(shifts.startsAt, from));
    if (before) conditions.push(lt(shifts.startsAt, before));

    const rows = await db
      .select()
      .from(shifts)
      .where(and(...conditions))
      .orderBy(asc(shifts.startsAt), asc(shifts.id));
    const filled = await filledCounts(db);
    const minSpots = spots === undefined ? undefined : Number(spots);
    const views = rows
      .map((row) => shiftView(row, filled.get(row.id) ?? 0))
      .filter((view) => minSpots === undefined || view.spotsLeft >= minSpots);
    res.json(views);
  });

  router.post("/", async (req, res) => {
    requireCoordinator(req);
    const input = parseBody(shiftCreate, req.body);
    const timeProblem = shiftTimeError(input.startsAt, input.endsAt);
    if (timeProblem) throw badRequest(timeProblem);
    if (input.startsAt.getTime() < Date.now()) throw badRequest("a new shift can't start in the past");

    const id = randomUUID();
    await db.insert(shifts).values({
      id,
      title: input.title,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      cap: input.cap,
      status: "open",
    });
    res.status(201).json(await viewOf(await findShift(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(await viewOf(await findShift(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    const row = await findShift(req.params.id);
    const input = parseBody(shiftPatch, req.body);
    if (row.status === "cancelled") throw conflict("a cancelled shift is kept as it is");

    const startsAt = input.startsAt ?? row.startsAt;
    const endsAt = input.endsAt ?? row.endsAt;
    const timeProblem = shiftTimeError(startsAt, endsAt);
    if (timeProblem) throw badRequest(timeProblem);

    const timesChanged =
      startsAt.getTime() !== row.startsAt.getTime() || endsAt.getTime() !== row.endsAt.getTime();
    const filled = await confirmedCount(db, row.id);
    if (timesChanged) {
      if (filled > 0) throw conflict("a shift's times can't change once someone has signed up");
      if (startsAt.getTime() < Date.now() && startsAt.getTime() !== row.startsAt.getTime()) {
        throw badRequest("a shift can't start in the past");
      }
    }
    if (input.cap !== undefined && input.cap < filled) {
      throw conflict(`a shift can't take fewer people than have signed up (${filled})`);
    }

    await db
      .update(shifts)
      .set({
        title: input.title ?? row.title,
        startsAt,
        endsAt,
        cap: input.cap ?? row.cap,
      })
      .where(eq(shifts.id, row.id));
    res.json(await viewOf(await findShift(row.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    const row = await findShift(req.params.id);
    const [anySignup] = await db.select({ id: signups.id }).from(signups).where(eq(signups.shiftId, row.id));
    if (anySignup) throw conflict("a shift with sign-ups can't be removed; cancel it instead");
    await db.delete(shifts).where(eq(shifts.id, row.id));
    res.status(204).end();
  });

  router.post("/:id/cancel", async (req, res) => {
    requireCoordinator(req);
    const row = await findShift(req.params.id);
    if (row.status === "cancelled") throw conflict("this shift is already cancelled");
    await db.transaction(async (tx) => {
      await tx.update(shifts).set({ status: "cancelled" satisfies ShiftStatus }).where(eq(shifts.id, row.id));
      await tx
        .update(signups)
        .set({ status: "cancelled" })
        .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
    });
    res.json(await viewOf(await findShift(row.id)));
  });

  router.get("/:id/signups", async (req, res) => {
    const row = await findShift(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.shiftId, row.id));
    res.json(rows.map(signupView));
  });

  return router;
}
