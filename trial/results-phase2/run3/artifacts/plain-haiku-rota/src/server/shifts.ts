import { and, asc, eq, gte, lt, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SHIFT_MAX_MS, zonedDateTime } from "../shared/time.ts";
import { shiftInput, shiftStatuses } from "../shared/shifts.ts";
import {
  badRequest,
  conflict,
  notFound,
  parseBody,
  queryInt,
  queryText,
  requireCoordinator,
  serialize,
} from "./http.ts";
import { filledCounts, instant, shiftJson, signupJson } from "./views.ts";

/** Checks a shift's window; the start must not be in the past when checkStart is set. */
function checkWindow(startsAt: string, endsAt: string, checkStart: boolean) {
  const starts = Date.parse(startsAt);
  const ends = Date.parse(endsAt);
  if (checkStart && starts < Date.now()) throw badRequest("startsAt can't be in the past");
  if (ends <= starts) throw badRequest("endsAt must be after startsAt");
  if (ends - starts > SHIFT_MAX_MS) throw badRequest("a shift may not be longer than 12 hours");
  return { starts: new Date(starts), ends: new Date(ends) };
}

function queryInstant(value: unknown, name: string): Date | undefined {
  const text = queryText(value, name);
  if (text === undefined) return undefined;
  if (!zonedDateTime.safeParse(text).success) {
    throw badRequest(`${name} must be a date-time with a zone, such as 2031-05-03T09:00:00Z`);
  }
  return new Date(text);
}

export function shiftsRouter(db: Db): Router {
  const router = Router();

  async function findShift(id: string) {
    const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
    if (!row) throw notFound("shift not found");
    return row;
  }

  router.get("/", async (req, res) => {
    const status = queryText(req.query.status, "status");
    if (status !== undefined && !(shiftStatuses as readonly string[]).includes(status)) {
      throw badRequest("status must be open or cancelled");
    }
    const from = queryInstant(req.query["startsAt.gte"], "startsAt.gte");
    const before = queryInstant(req.query["startsAt.lt"], "startsAt.lt");
    const minSpots = queryInt(req.query["spotsLeft.gte"], "spotsLeft.gte");

    const conditions: SQL[] = [];
    if (status !== undefined) conditions.push(eq(shifts.status, status));
    if (from) conditions.push(gte(shifts.startsAt, from));
    if (before) conditions.push(lt(shifts.startsAt, before));

    const rows = await db
      .select()
      .from(shifts)
      .where(and(...conditions))
      .orderBy(asc(shifts.startsAt), asc(shifts.id));
    const counts = await filledCounts(db);
    const views = rows
      .map((r) => shiftJson(r, counts.get(r.id) ?? 0))
      .filter((v) => minSpots === undefined || v.spotsLeft >= minSpots);
    res.json(views);
  });

  router.get("/:id", async (req, res) => {
    const row = await findShift(req.params.id);
    const counts = await filledCounts(db);
    res.json(shiftJson(row, counts.get(row.id) ?? 0));
  });

  router.get("/:id/signups", async (req, res) => {
    const row = await findShift(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.shiftId, row.id));
    res.json(rows.map((r) => signupJson(r)));
  });

  router.post("/", async (req, res) => {
    requireCoordinator(req);
    const input = parseBody(shiftInput, req.body);
    const row = await serialize(async () => {
      const span = checkWindow(input.startsAt, input.endsAt, true);
      const [inserted] = await db
        .insert(shifts)
        .values({
          id: randomUUID(),
          title: input.title,
          startsAt: span.starts,
          endsAt: span.ends,
          cap: input.cap,
        })
        .returning();
      return inserted;
    });
    res.status(201).json(shiftJson(row, 0));
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    const view = await serialize(async () => {
      const row = await findShift(req.params.id);
      if (row.status === "cancelled") throw conflict("a cancelled shift is kept as it is");
      const input = parseBody(shiftInput.partial(), req.body);

      const existing = await db.select().from(signups).where(eq(signups.shiftId, row.id));
      const filled = existing.filter((s) => s.status === "confirmed").length;

      const startsChanged = input.startsAt !== undefined && Date.parse(input.startsAt) !== row.startsAt.getTime();
      const endsChanged = input.endsAt !== undefined && Date.parse(input.endsAt) !== row.endsAt.getTime();
      if ((startsChanged || endsChanged) && existing.length > 0) {
        throw conflict("times can't change once someone has signed up");
      }
      if (input.cap !== undefined && input.cap < filled) {
        throw conflict(`cap can't be below the ${filled} people already signed up`);
      }

      const span = checkWindow(
        input.startsAt ?? instant(row.startsAt),
        input.endsAt ?? instant(row.endsAt),
        startsChanged,
      );
      const [updated] = await db
        .update(shifts)
        .set({
          title: input.title ?? row.title,
          startsAt: span.starts,
          endsAt: span.ends,
          cap: input.cap ?? row.cap,
        })
        .where(eq(shifts.id, row.id))
        .returning();
      return shiftJson(updated, filled);
    });
    res.json(view);
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    await serialize(async () => {
      const row = await findShift(req.params.id);
      const any = await db.select({ id: signups.id }).from(signups).where(eq(signups.shiftId, row.id)).limit(1);
      if (any.length > 0) throw conflict("a shift with sign-ups can't be removed; cancel it instead");
      await db.delete(shifts).where(eq(shifts.id, row.id));
    });
    res.status(204).end();
  });

  router.post("/:id/cancel", async (req, res) => {
    requireCoordinator(req);
    const view = await serialize(async () => {
      const row = await findShift(req.params.id);
      if (row.status === "cancelled") throw conflict("shift is already cancelled");
      await db
        .update(signups)
        .set({ status: "cancelled" })
        .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
      const [updated] = await db
        .update(shifts)
        .set({ status: "cancelled" })
        .where(eq(shifts.id, row.id))
        .returning();
      return shiftJson(updated, 0);
    });
    res.json(view);
  });

  return router;
}
