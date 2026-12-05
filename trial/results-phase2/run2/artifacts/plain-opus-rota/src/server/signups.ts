import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SIGNUP_STATUSES, signupCreateSchema } from "../shared/signups.ts";
import {
  badRequest,
  conflict,
  exclusive,
  handle,
  HttpError,
  notFound,
  parseBody,
  queryString,
  requireUser,
} from "./http.ts";
import { findShift, findSignup, findVolunteer, signupView } from "./views.ts";

export function signupsRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const where: SQL[] = [];
      const shiftId = queryString(req.query.shiftId)?.trim();
      const volunteerId = queryString(req.query.volunteerId)?.trim();
      const status = queryString(req.query.status)?.trim();
      if (status && !(SIGNUP_STATUSES as readonly string[]).includes(status)) {
        throw badRequest(`status must be one of ${SIGNUP_STATUSES.join(", ")}`);
      }
      if (shiftId) where.push(eq(signups.shiftId, shiftId));
      if (volunteerId) where.push(eq(signups.volunteerId, volunteerId));
      if (status) where.push(eq(signups.status, status));
      const rows = await db
        .select()
        .from(signups)
        .where(where.length ? and(...where) : undefined)
        .orderBy(asc(signups.createdAt));
      res.json(rows.map(signupView));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      const who = requireUser(req);
      const input = parseBody(signupCreateSchema, req.body);
      const row = await exclusive(async () => {
        const shift = await findShift(db, input.shiftId);
        if (!shift) throw badRequest("Unknown shift");
        const volunteer = await findVolunteer(db, input.volunteerId);
        if (!volunteer) throw badRequest("Unknown volunteer");
        if (!who.coordinator && volunteer.userName !== who.userId) {
          throw new HttpError(403, "You may only sign yourself up");
        }
        if (shift.status === "cancelled") throw conflict("This shift is cancelled");
        const onShift = await db
          .select()
          .from(signups)
          .where(and(eq(signups.shiftId, shift.id), eq(signups.status, "confirmed")));
        if (onShift.some((s) => s.volunteerId === volunteer.id)) {
          throw conflict("This volunteer is already signed up for this shift");
        }
        if (onShift.length >= shift.cap) throw conflict("This shift is full");
        const theirs = await db
          .select({ id: shifts.id, title: shifts.title, startsAt: shifts.startsAt, endsAt: shifts.endsAt })
          .from(signups)
          .innerJoin(shifts, eq(shifts.id, signups.shiftId))
          .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
        const clash = theirs.find(
          (s) => s.startsAt.getTime() < shift.endsAt.getTime() && shift.startsAt.getTime() < s.endsAt.getTime(),
        );
        if (clash) throw conflict(`This overlaps another shift they are on: ${clash.title}`);
        const [created] = await db
          .insert(signups)
          .values({
            id: randomUUID(),
            shiftId: shift.id,
            volunteerId: volunteer.id,
            status: "confirmed",
            signedUpBy: who.userId,
          })
          .returning();
        return created!;
      });
      res.status(201).json(signupView(row));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const row = await findSignup(db, String(req.params.id));
      if (!row) throw notFound("Sign-up not found");
      res.json(signupView(row));
    }),
  );

  router.post(
    "/:id/cancel",
    handle(async (req, res) => {
      const who = requireUser(req);
      const id = String(req.params.id);
      const row = await exclusive(async () => {
        const current = await findSignup(db, id);
        if (!current) throw notFound("Sign-up not found");
        if (!who.coordinator) {
          const volunteer = await findVolunteer(db, current.volunteerId);
          if (!volunteer || volunteer.userName !== who.userId) {
            throw new HttpError(403, "Only the volunteer or a coordinator may cancel this sign-up");
          }
        }
        if (current.status === "cancelled") throw conflict("This sign-up is already cancelled");
        await db.update(signups).set({ status: "cancelled" }).where(eq(signups.id, id));
        return (await findSignup(db, id))!;
      });
      res.json(signupView(row));
    }),
  );

  return router;
}
