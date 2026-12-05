import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { shifts, signups, volunteers } from "../../db/schema.ts";
import { signupCreate } from "../../shared/signup.ts";
import { overlaps } from "../../shared/rules.ts";
import { ApiError, callerOf, notFound, parseBody, requireUser } from "../http.ts";
import { loadAll, serialized, type SignupRow } from "../store.ts";
import { shiftOut, signupOut } from "../present.ts";

const STATUSES = ["confirmed", "cancelled"];

export function signupsRouter(db: Db): Router {
  const r = Router();

  async function findSignup(id: string): Promise<SignupRow> {
    const [row] = await db.select().from(signups).where(eq(signups.id, id));
    if (!row) throw notFound("sign-up");
    return row;
  }

  r.get("/", async (req, res) => {
    const q = req.query;
    for (const key of ["shiftId", "volunteerId"] as const) {
      if (q[key] !== undefined && typeof q[key] !== "string") throw new ApiError(400, `${key} must be an id`);
    }
    if (q.status !== undefined && (typeof q.status !== "string" || !STATUSES.includes(q.status))) {
      throw new ApiError(400, "status must be confirmed or cancelled");
    }
    const rows = await db.select().from(signups);
    const out = rows
      .filter((g) => q.shiftId === undefined || g.shiftId === q.shiftId)
      .filter((g) => q.volunteerId === undefined || g.volunteerId === q.volunteerId)
      .filter((g) => q.status === undefined || g.status === q.status)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    res.json(out.map(signupOut));
  });

  r.get("/:id", async (req, res) => {
    res.json(signupOut(await findSignup(req.params.id)));
  });

  r.post("/", async (req, res) => {
    const caller = callerOf(req);
    const me = requireUser(caller);
    const input = parseBody(signupCreate, req.body);

    const [shift] = await db.select().from(shifts).where(eq(shifts.id, input.shiftId));
    if (!shift) throw new ApiError(400, "unknown shift");
    const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
    if (!volunteer) throw new ApiError(400, "unknown volunteer");
    if (!caller.coordinator && volunteer.userName !== me) {
      throw new ApiError(403, "you may only sign yourself up");
    }

    const row = await serialized(async () => {
      const { shs, sgs } = await loadAll(db);
      if (shift.status === "cancelled") throw new ApiError(409, "this shift is cancelled");
      if (shiftOut(shift, sgs).spotsLeft <= 0) throw new ApiError(409, "this shift is full");
      const mine = sgs.filter((g) => g.volunteerId === volunteer.id && g.status === "confirmed");
      if (mine.some((g) => g.shiftId === shift.id)) throw new ApiError(409, "already signed up for this shift");
      for (const g of mine) {
        const other = shs.find((s) => s.id === g.shiftId);
        if (other && overlaps(shift.startsAt, shift.endsAt, other.startsAt, other.endsAt)) {
          throw new ApiError(409, "this overlaps another shift the volunteer is signed up for");
        }
      }
      const created: SignupRow = {
        id: randomUUID(),
        shiftId: shift.id,
        volunteerId: volunteer.id,
        status: "confirmed",
        signedUpBy: me,
        createdAt: new Date(),
      };
      await db.insert(signups).values(created);
      return created;
    });
    res.status(201).json(signupOut(row));
  });

  r.post("/:id/cancel", async (req, res) => {
    const caller = callerOf(req);
    const me = requireUser(caller);
    const current = await findSignup(req.params.id);
    const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, current.volunteerId));
    if (!caller.coordinator && volunteer?.userName !== me) {
      throw new ApiError(403, "only the volunteer or a coordinator can cancel this sign-up");
    }
    const updated = await serialized(async () => {
      if (current.status === "cancelled") throw new ApiError(409, "this sign-up is already cancelled");
      await db.update(signups).set({ status: "cancelled" }).where(eq(signups.id, current.id));
      return { ...current, status: "cancelled" };
    });
    res.json(signupOut(updated));
  });

  return r;
}
