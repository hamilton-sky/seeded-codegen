import { Router } from "express";
import { and, asc, eq, ne, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { shifts, signups } from "../db/schema.ts";
import { SIGNUP_STATUSES, signupCreate, type Signup } from "../shared/signups.ts";
import { filledOf, findShift, findSignup, findVolunteer, signupOut } from "./data.ts";
import { badRequest, conflict, exclusive, HttpError, notFound, parseBody, requireCaller } from "./http.ts";

export async function listSignups(
  db: Db,
  filter: { shiftId?: string; volunteerId?: string; status?: string },
): Promise<Signup[]> {
  const conds: SQL[] = [];
  if (filter.shiftId) conds.push(eq(signups.shiftId, filter.shiftId));
  if (filter.volunteerId) conds.push(eq(signups.volunteerId, filter.volunteerId));
  if (filter.status) conds.push(eq(signups.status, filter.status));
  const rows = await db
    .select()
    .from(signups)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(signups.createdAt), asc(signups.id));
  return rows.map(signupOut);
}

function q(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const s = (Array.isArray(v) ? String(v[v.length - 1]) : String(v)).trim();
  return s === "" ? undefined : s;
}

export function signupsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const status = q(req.query.status);
    if (status !== undefined && !SIGNUP_STATUSES.includes(status as never)) {
      throw badRequest(`status must be one of ${SIGNUP_STATUSES.join(", ")}`);
    }
    res.json(await listSignups(db, { shiftId: q(req.query.shiftId), volunteerId: q(req.query.volunteerId), status }));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const body = parseBody(signupCreate, req.body);
    const created = await exclusive(async () => {
      const shift = await findShift(db, body.shiftId);
      if (!shift) throw badRequest(`Shift ${body.shiftId} does not exist`);
      const volunteer = await findVolunteer(db, body.volunteerId);
      if (!volunteer) throw badRequest(`Volunteer ${body.volunteerId} does not exist`);
      if (!caller.coordinator && volunteer.userName !== caller.userId) {
        throw new HttpError(403, "You may only sign yourself up");
      }
      if (shift.status === "cancelled") throw conflict("This shift is cancelled");
      const mine = await db
        .select({ signup: signups, shift: shifts })
        .from(signups)
        .innerJoin(shifts, eq(signups.shiftId, shifts.id))
        .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
      if (mine.some((m) => m.signup.shiftId === shift.id)) {
        throw conflict(`${volunteer.fullName} is already signed up for this shift`);
      }
      if ((await filledOf(db, shift.id)) >= shift.cap) throw conflict("This shift is full");
      const clash = mine.find(
        (m) => m.shift.startsAt.getTime() < shift.endsAt.getTime() && m.shift.endsAt.getTime() > shift.startsAt.getTime(),
      );
      if (clash) throw conflict(`${volunteer.fullName} is already on "${clash.shift.title}", which overlaps this shift`);
      const [row] = await db
        .insert(signups)
        .values({
          id: randomUUID(),
          shiftId: shift.id,
          volunteerId: volunteer.id,
          status: "confirmed",
          signedUpBy: caller.userId,
        })
        .returning();
      return row!;
    });
    res.status(201).json(signupOut(created));
  });

  router.get("/:id", async (req, res) => {
    const row = await findSignup(db, req.params.id);
    if (!row) throw notFound(`Sign-up ${req.params.id} not found`);
    res.json(signupOut(row));
  });

  router.post("/:id/cancel", async (req, res) => {
    const caller = requireCaller(req);
    const out = await exclusive(async () => {
      const row = await findSignup(db, req.params.id);
      if (!row) throw notFound(`Sign-up ${req.params.id} not found`);
      if (!caller.coordinator) {
        const volunteer = await findVolunteer(db, row.volunteerId);
        if (volunteer?.userName !== caller.userId) {
          throw new HttpError(403, "Only the volunteer or a coordinator may cancel this sign-up");
        }
      }
      if (row.status === "cancelled") throw conflict("This sign-up is already cancelled");
      const [updated] = await db
        .update(signups)
        .set({ status: "cancelled" })
        .where(and(eq(signups.id, row.id), ne(signups.status, "cancelled")))
        .returning();
      return updated!;
    });
    res.json(signupOut(out));
  });

  return router;
}
