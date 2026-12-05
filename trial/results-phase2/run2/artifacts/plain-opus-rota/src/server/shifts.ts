import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SHIFT_STATUSES, shiftCreateSchema, shiftTimesProblem, shiftUpdateSchema } from "../shared/shifts.ts";
import {
  badRequest,
  conflict,
  exclusive,
  handle,
  notFound,
  parseBody,
  queryString,
  requireCoordinator,
} from "./http.ts";
import { findShift, shiftView, shiftViews, signupView } from "./views.ts";

const zoned = z.iso.datetime({ offset: true });

function timeQuery(req: Request, name: string): number | undefined {
  const raw = queryString(req.query[name]);
  if (raw === undefined || raw.trim() === "") return undefined;
  if (!zoned.safeParse(raw.trim()).success) {
    throw badRequest(`${name} must be a date-time with a time zone, like 2031-05-03T09:00:00Z`);
  }
  return new Date(raw.trim()).getTime();
}

function intQuery(req: Request, name: string): number | undefined {
  const raw = queryString(req.query[name]);
  if (raw === undefined || raw.trim() === "") return undefined;
  if (!/^-?\d+$/.test(raw.trim())) throw badRequest(`${name} must be a whole number`);
  return Number(raw.trim());
}

async function confirmedCount(db: Db, shiftId: string): Promise<number> {
  const rows = await db
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return rows.length;
}

export function shiftsRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const status = queryString(req.query.status)?.trim();
      if (status && !(SHIFT_STATUSES as readonly string[]).includes(status)) {
        throw badRequest(`status must be one of ${SHIFT_STATUSES.join(", ")}`);
      }
      const gte = timeQuery(req, "startsAt.gte");
      const lt = timeQuery(req, "startsAt.lt");
      const spotsGte = intQuery(req, "spotsLeft.gte");
      const spotsLte = intQuery(req, "spotsLeft.lte");
      const rows = await db.select().from(shifts).orderBy(asc(shifts.startsAt), asc(shifts.createdAt));
      const views = await shiftViews(db, rows);
      res.json(
        views.filter((s) => {
          const t = new Date(s.startsAt).getTime();
          if (status && s.status !== status) return false;
          if (gte !== undefined && t < gte) return false;
          if (lt !== undefined && t >= lt) return false;
          if (spotsGte !== undefined && s.spotsLeft < spotsGte) return false;
          if (spotsLte !== undefined && s.spotsLeft > spotsLte) return false;
          return true;
        }),
      );
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      requireCoordinator(req);
      const input = parseBody(shiftCreateSchema, req.body);
      const startsAt = new Date(input.startsAt);
      if (startsAt.getTime() < Date.now()) throw badRequest("A new shift can't start in the past");
      const [row] = await db
        .insert(shifts)
        .values({
          id: randomUUID(),
          title: input.title,
          startsAt,
          endsAt: new Date(input.endsAt),
          cap: input.cap,
          status: "open",
        })
        .returning();
      res.status(201).json(await shiftView(db, row!));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const row = await findShift(db, String(req.params.id));
      if (!row) throw notFound("Shift not found");
      res.json(await shiftView(db, row));
    }),
  );

  router.get(
    "/:id/signups",
    handle(async (req, res) => {
      const row = await findShift(db, String(req.params.id));
      if (!row) throw notFound("Shift not found");
      const rows = await db.select().from(signups).where(eq(signups.shiftId, row.id)).orderBy(asc(signups.createdAt));
      res.json(rows.map(signupView));
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      requireCoordinator(req);
      const id = String(req.params.id);
      if (!(await findShift(db, id))) throw notFound("Shift not found");
      const input = parseBody(shiftUpdateSchema, req.body);
      const row = await exclusive(async () => {
        const current = await findShift(db, id);
        if (!current) throw notFound("Shift not found");
        const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
        const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : current.endsAt;
        const problem = shiftTimesProblem(startsAt, endsAt);
        if (problem) throw badRequest(problem.message);
        const startMoved = startsAt.getTime() !== current.startsAt.getTime();
        const endMoved = endsAt.getTime() !== current.endsAt.getTime();
        if (startMoved && startsAt.getTime() < Date.now()) throw badRequest("A shift can't be moved into the past");
        if (current.status === "cancelled") throw conflict("This shift is cancelled and is kept as it is");
        const filled = await confirmedCount(db, id);
        if ((startMoved || endMoved) && filled > 0) {
          throw conflict("People have signed up for this shift, so its times can't change");
        }
        if (input.cap !== undefined && input.cap < filled) {
          throw conflict(`${filled} people have signed up, so the cap can't be below ${filled}`);
        }
        const changes: Partial<typeof shifts.$inferInsert> = {};
        if (input.title !== undefined) changes.title = input.title;
        if (startMoved) changes.startsAt = startsAt;
        if (endMoved) changes.endsAt = endsAt;
        if (input.cap !== undefined) changes.cap = input.cap;
        if (Object.keys(changes).length > 0) await db.update(shifts).set(changes).where(eq(shifts.id, id));
        return (await findShift(db, id))!;
      });
      res.json(await shiftView(db, row));
    }),
  );

  router.post(
    "/:id/cancel",
    handle(async (req, res) => {
      requireCoordinator(req);
      const id = String(req.params.id);
      const row = await exclusive(async () => {
        const current = await findShift(db, id);
        if (!current) throw notFound("Shift not found");
        if (current.status === "cancelled") throw conflict("This shift is already cancelled");
        await db.update(shifts).set({ status: "cancelled" }).where(eq(shifts.id, id));
        await db
          .update(signups)
          .set({ status: "cancelled" })
          .where(and(eq(signups.shiftId, id), eq(signups.status, "confirmed")));
        return (await findShift(db, id))!;
      });
      res.json(await shiftView(db, row));
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      requireCoordinator(req);
      const id = String(req.params.id);
      await exclusive(async () => {
        if (!(await findShift(db, id))) throw notFound("Shift not found");
        if ((await confirmedCount(db, id)) > 0) {
          throw conflict("This shift has sign-ups and can't be removed; cancel it instead");
        }
        await db.delete(signups).where(eq(signups.shiftId, id));
        await db.delete(shifts).where(eq(shifts.id, id));
      });
      res.status(204).end();
    }),
  );

  return router;
}
