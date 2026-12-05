import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { shifts, signups } from "../../db/schema.ts";
import { shiftCreate, shiftPatch } from "../../shared/shift.ts";
import { windowProblem } from "../../shared/rules.ts";
import { ApiError, callerOf, notFound, parseBody, requireCoordinator } from "../http.ts";
import { confirmedFor, loadAll, serialized, type ShiftRow } from "../store.ts";
import { shiftOut, signupOut } from "../present.ts";

const STATUSES = ["open", "cancelled"];
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function parseWhenParam(name: string, value: unknown): Date {
  if (typeof value !== "string" || !ISO_WITH_ZONE.test(value)) {
    throw new ApiError(400, `${name} must be a date-time with a zone, like 2031-05-03T09:00:00Z`);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new ApiError(400, `${name} is not a valid date-time`);
  return d;
}

export function shiftsRouter(db: Db): Router {
  const r = Router();

  async function findShift(id: string): Promise<ShiftRow> {
    const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
    if (!row) throw notFound("shift");
    return row;
  }

  r.get("/", async (req, res) => {
    const q = req.query;
    const status = q.status;
    if (status !== undefined && (typeof status !== "string" || !STATUSES.includes(status))) {
      throw new ApiError(400, "status must be open or cancelled");
    }
    const gte = q["startsAt.gte"] !== undefined ? parseWhenParam("startsAt.gte", q["startsAt.gte"]) : null;
    const lt = q["startsAt.lt"] !== undefined ? parseWhenParam("startsAt.lt", q["startsAt.lt"]) : null;
    let spotsGte: number | null = null;
    if (q["spotsLeft.gte"] !== undefined) {
      const n = Number(q["spotsLeft.gte"]);
      if (typeof q["spotsLeft.gte"] !== "string" || !Number.isInteger(n)) {
        throw new ApiError(400, "spotsLeft.gte must be a whole number");
      }
      spotsGte = n;
    }

    const { shs, sgs } = await loadAll(db);
    const rows = shs
      .filter((s) => status === undefined || s.status === status)
      .filter((s) => gte === null || s.startsAt.getTime() >= gte.getTime())
      .filter((s) => lt === null || s.startsAt.getTime() < lt.getTime())
      .map((s) => shiftOut(s, sgs))
      .filter((s) => spotsGte === null || s.spotsLeft >= spotsGte)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    res.json(rows);
  });

  r.get("/:id", async (req, res) => {
    const s = await findShift(req.params.id);
    const { sgs } = await loadAll(db);
    res.json(shiftOut(s, sgs));
  });

  r.post("/", async (req, res) => {
    requireCoordinator(callerOf(req));
    const input = parseBody(shiftCreate, req.body);
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const problem = windowProblem(startsAt, endsAt);
    if (problem) throw new ApiError(400, problem);
    if (startsAt.getTime() < Date.now()) throw new ApiError(400, "a new shift can't start in the past");

    const row: ShiftRow = {
      id: randomUUID(),
      title: input.title,
      startsAt,
      endsAt,
      cap: input.cap,
      status: "open",
    };
    await serialized(() => db.insert(shifts).values(row));
    res.status(201).json(shiftOut(row, []));
  });

  r.patch("/:id", async (req, res) => {
    requireCoordinator(callerOf(req));
    const current = await findShift(req.params.id);
    const input = parseBody(shiftPatch, req.body);
    const updated = await serialized(async () => {
      const { sgs } = await loadAll(db);
      if (current.status === "cancelled") throw new ApiError(409, "a cancelled shift is kept as it is");

      const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
      const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : current.endsAt;
      const timesChange =
        startsAt.getTime() !== current.startsAt.getTime() || endsAt.getTime() !== current.endsAt.getTime();
      if (timesChange) {
        if (sgs.some((g) => g.shiftId === current.id)) {
          throw new ApiError(409, "someone has signed up for this shift, so its times can't change");
        }
        const problem = windowProblem(startsAt, endsAt);
        if (problem) throw new ApiError(400, problem);
      }

      const cap = input.cap ?? current.cap;
      if (cap < confirmedFor(sgs, current.id).length) {
        throw new ApiError(409, "the shift can't take fewer people than have signed up");
      }

      const changes = {
        title: input.title ?? current.title,
        startsAt,
        endsAt,
        cap,
      };
      await db.update(shifts).set(changes).where(eq(shifts.id, current.id));
      return { ...current, ...changes };
    });
    const { sgs } = await loadAll(db);
    res.json(shiftOut(updated, sgs));
  });

  r.delete("/:id", async (req, res) => {
    requireCoordinator(callerOf(req));
    const current = await findShift(req.params.id);
    await serialized(async () => {
      const [existing] = await db.select().from(signups).where(eq(signups.shiftId, current.id));
      if (existing) throw new ApiError(409, "a shift with sign-ups can't be removed; cancel it instead");
      await db.delete(shifts).where(eq(shifts.id, current.id));
    });
    res.status(204).end();
  });

  r.post("/:id/cancel", async (req, res) => {
    requireCoordinator(callerOf(req));
    const current = await findShift(req.params.id);
    const updated = await serialized(async () => {
      if (current.status === "cancelled") throw new ApiError(409, "this shift is already cancelled");
      await db.transaction(async (tx) => {
        await tx.update(shifts).set({ status: "cancelled" }).where(eq(shifts.id, current.id));
        await tx
          .update(signups)
          .set({ status: "cancelled" })
          .where(and(eq(signups.shiftId, current.id), eq(signups.status, "confirmed")));
      });
      return { ...current, status: "cancelled" };
    });
    const { sgs } = await loadAll(db);
    res.json(shiftOut(updated, sgs));
  });

  r.get("/:id/signups", async (req, res) => {
    await findShift(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.shiftId, req.params.id));
    res.json(rows.map(signupOut));
  });

  return r;
}
