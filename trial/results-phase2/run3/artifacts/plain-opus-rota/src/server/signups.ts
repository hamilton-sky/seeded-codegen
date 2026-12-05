import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SIGNUP_STATUSES, signupCreate } from "../shared/signups.ts";
import { HttpError, badRequest, conflict, notFound, parse, signedIn } from "./http.ts";
import { confirmedCounts, findShift, findVolunteer, signupView } from "./store.ts";

function query(req: Request, name: string): string | undefined {
  const v = req.query[name];
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

export function signupsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const shiftId = query(req, "shiftId");
    const volunteerId = query(req, "volunteerId");
    const status = query(req, "status");
    if (status !== undefined && !(SIGNUP_STATUSES as readonly string[]).includes(status)) {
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
  });

  router.post("/", async (req, res) => {
    const who = signedIn(req);
    const input = parse(signupCreate, req.body);
    const created = await db.transaction(async (tx) => {
      const shift = await findShift(tx, input.shiftId);
      if (!shift) throw badRequest(`No shift with id ${input.shiftId}`);
      const volunteer = await findVolunteer(tx, input.volunteerId);
      if (!volunteer) throw badRequest(`No volunteer with id ${input.volunteerId}`);
      if (!who.coordinator && volunteer.userName !== who.userId) {
        throw new HttpError(403, "You may only sign yourself up");
      }
      if (shift.status === "cancelled") throw conflict("This shift is cancelled");
      const mine = await tx
        .select({ signupShiftId: signups.shiftId, startsAt: shifts.startsAt, endsAt: shifts.endsAt, title: shifts.title })
        .from(signups)
        .innerJoin(shifts, eq(signups.shiftId, shifts.id))
        .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
      if (mine.some((m) => m.signupShiftId === shift.id)) {
        throw conflict(`${volunteer.fullName} is already signed up for this shift`);
      }
      const filled = (await confirmedCounts(tx, [shift.id])).get(shift.id) ?? 0;
      if (filled >= shift.cap) throw conflict("This shift is full");
      const clash = mine.find((m) => m.startsAt < shift.endsAt && m.endsAt > shift.startsAt);
      if (clash) throw conflict(`${volunteer.fullName} already works an overlapping shift: ${clash.title}`);
      const [row] = await tx
        .insert(signups)
        .values({
          id: randomUUID(),
          shiftId: shift.id,
          volunteerId: volunteer.id,
          status: "confirmed",
          signedUpBy: who.userId,
        })
        .returning();
      return row!;
    });
    res.status(201).json(signupView(created));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(signups).where(eq(signups.id, req.params.id));
    if (!row) throw notFound(`No sign-up with id ${req.params.id}`);
    res.json(signupView(row));
  });

  router.post("/:id/cancel", async (req, res) => {
    const who = signedIn(req);
    const [row] = await db.select().from(signups).where(eq(signups.id, req.params.id));
    if (!row) throw notFound(`No sign-up with id ${req.params.id}`);
    if (!who.coordinator) {
      const volunteer = await findVolunteer(db, row.volunteerId);
      if (!volunteer || volunteer.userName !== who.userId) {
        throw new HttpError(403, "Only the volunteer or a coordinator may cancel this sign-up");
      }
    }
    if (row.status === "cancelled") throw conflict("This sign-up is already cancelled");
    const [updated] = await db.update(signups).set({ status: "cancelled" }).where(eq(signups.id, row.id)).returning();
    res.json(signupView(updated!));
  });

  return router;
}
