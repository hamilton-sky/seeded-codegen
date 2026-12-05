import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers } from "../db/schema.ts";
import { SIGNUP_STATUSES, signupCreate } from "../shared/signup.ts";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  parseBody,
  queryString,
  requireCaller,
} from "./http.ts";
import { signupView } from "./views.ts";

export function signupsRouter(db: Db): Router {
  const router = Router();

  async function findSignup(id: string) {
    const [row] = await db.select().from(signups).where(eq(signups.id, id));
    if (!row) throw notFound("sign-up not found");
    return row;
  }

  router.get("/", async (req, res) => {
    const shiftId = queryString(req.query.shiftId, "shiftId");
    const volunteerId = queryString(req.query.volunteerId, "volunteerId");
    const status = queryString(req.query.status, "status");
    if (status !== undefined && !(SIGNUP_STATUSES as readonly string[]).includes(status)) {
      throw badRequest("status must be confirmed or cancelled");
    }
    const conditions = [];
    if (shiftId !== undefined) conditions.push(eq(signups.shiftId, shiftId));
    if (volunteerId !== undefined) conditions.push(eq(signups.volunteerId, volunteerId));
    if (status !== undefined) conditions.push(eq(signups.status, status));
    const rows = await db
      .select()
      .from(signups)
      .where(and(...conditions))
      .orderBy(asc(signups.id));
    res.json(rows.map(signupView));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const input = parseBody(signupCreate, req.body);

    const [shift] = await db.select().from(shifts).where(eq(shifts.id, input.shiftId));
    if (!shift) throw badRequest("unknown shift");
    const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
    if (!volunteer) throw badRequest("unknown volunteer");
    if (!caller.coordinator && volunteer.userName !== caller.userId) {
      throw forbidden("you may only sign yourself up");
    }

    const id = randomUUID();
    await db.transaction(async (tx) => {
      if (shift.status === "cancelled") throw conflict("this shift is cancelled");

      const [{ n: taken }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(signups)
        .where(and(eq(signups.shiftId, shift.id), eq(signups.status, "confirmed")));
      if (taken >= shift.cap) throw conflict("this shift is full");

      // The volunteer's other confirmed shifts, to refuse a second sign-up or an overlap.
      const mine = await tx
        .select({ shiftId: signups.shiftId, shift: shifts })
        .from(signups)
        .innerJoin(shifts, eq(signups.shiftId, shifts.id))
        .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
      if (mine.some((m) => m.shiftId === shift.id)) throw conflict("this volunteer is already on this shift");
      // One may start the minute the other ends, so the comparison is strict.
      const overlaps = mine.some(
        (m) => m.shift.startsAt.getTime() < shift.endsAt.getTime() && shift.startsAt.getTime() < m.shift.endsAt.getTime(),
      );
      if (overlaps) throw conflict("this volunteer already has a shift that overlaps this one");

      await tx.insert(signups).values({
        id,
        shiftId: shift.id,
        volunteerId: volunteer.id,
        status: "confirmed",
        signedUpBy: caller.userId,
      });
    });

    res.status(201).json(signupView(await findSignup(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(signupView(await findSignup(req.params.id)));
  });

  router.post("/:id/cancel", async (req, res) => {
    const caller = requireCaller(req);
    const row = await findSignup(req.params.id);
    const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, row.volunteerId));
    const own = volunteer?.userName === caller.userId;
    if (!caller.coordinator && !own) throw forbidden("only the volunteer or a coordinator may cancel this sign-up");
    if (row.status === "cancelled") throw conflict("this sign-up is already cancelled");
    await db.update(signups).set({ status: "cancelled" }).where(eq(signups.id, row.id));
    res.json(signupView(await findSignup(row.id)));
  });

  return router;
}
