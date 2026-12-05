import { and, asc, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers } from "../db/schema.ts";
import { signupInput, signupStatuses } from "../shared/signups.ts";
import {
  badRequest,
  caller,
  conflict,
  forbidden,
  notFound,
  parseBody,
  queryText,
  requireUser,
  serialize,
} from "./http.ts";
import { signupJson } from "./views.ts";

export function signupsRouter(db: Db): Router {
  const router = Router();

  async function findSignup(id: string) {
    const [row] = await db.select().from(signups).where(eq(signups.id, id));
    if (!row) throw notFound("sign-up not found");
    return row;
  }

  router.get("/", async (req, res) => {
    const conditions: SQL[] = [];
    const shiftId = queryText(req.query.shiftId, "shiftId");
    const volunteerId = queryText(req.query.volunteerId, "volunteerId");
    const status = queryText(req.query.status, "status");
    if (shiftId !== undefined) conditions.push(eq(signups.shiftId, shiftId));
    if (volunteerId !== undefined) conditions.push(eq(signups.volunteerId, volunteerId));
    if (status !== undefined) {
      if (!(signupStatuses as readonly string[]).includes(status)) {
        throw badRequest("status must be confirmed or cancelled");
      }
      conditions.push(eq(signups.status, status));
    }
    const rows = await db
      .select()
      .from(signups)
      .where(and(...conditions))
      .orderBy(asc(signups.id));
    res.json(rows.map((r) => signupJson(r)));
  });

  router.get("/:id", async (req, res) => {
    res.json(signupJson(await findSignup(req.params.id)));
  });

  router.post("/", async (req, res) => {
    const who = requireUser(req);
    const { coordinator } = caller(req);
    const input = parseBody(signupInput, req.body);
    const view = await serialize(async () => {
      const [shift] = await db.select().from(shifts).where(eq(shifts.id, input.shiftId));
      if (!shift) throw badRequest("unknown shift");
      const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
      if (!volunteer) throw badRequest("unknown volunteer");
      if (!coordinator && volunteer.userName !== who) {
        throw forbidden("you may only sign yourself up");
      }
      if (shift.status === "cancelled") throw conflict("shift is cancelled");

      const onShift = await db
        .select({ id: signups.id })
        .from(signups)
        .where(and(eq(signups.shiftId, shift.id), eq(signups.status, "confirmed")));
      if (onShift.length >= shift.cap) throw conflict("shift is full");

      const mine = await db
        .select({ shift: shifts })
        .from(signups)
        .innerJoin(shifts, eq(signups.shiftId, shifts.id))
        .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
      if (mine.some((m) => m.shift.id === shift.id)) throw conflict("already signed up for this shift");
      for (const { shift: other } of mine) {
        if (other.startsAt.getTime() < shift.endsAt.getTime() && other.endsAt.getTime() > shift.startsAt.getTime()) {
          throw conflict(`overlaps another shift the volunteer is on: ${other.title}`);
        }
      }

      const [row] = await db
        .insert(signups)
        .values({
          id: randomUUID(),
          shiftId: shift.id,
          volunteerId: volunteer.id,
          status: "confirmed",
          signedUpBy: who,
        })
        .returning();
      return signupJson(row);
    });
    res.status(201).json(view);
  });

  router.post("/:id/cancel", async (req, res) => {
    const who = requireUser(req);
    const { coordinator } = caller(req);
    const view = await serialize(async () => {
      const row = await findSignup(req.params.id);
      const [volunteer] = await db.select().from(volunteers).where(eq(volunteers.id, row.volunteerId));
      if (!coordinator && volunteer?.userName !== who) {
        throw forbidden("only the volunteer or a coordinator can cancel this sign-up");
      }
      if (row.status === "cancelled") throw conflict("sign-up is already cancelled");
      const [updated] = await db
        .update(signups)
        .set({ status: "cancelled" })
        .where(eq(signups.id, row.id))
        .returning();
      return signupJson(updated);
    });
    res.json(view);
  });

  return router;
}
