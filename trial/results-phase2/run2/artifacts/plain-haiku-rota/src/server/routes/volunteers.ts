import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { signups, volunteers } from "../../db/schema.ts";
import { volunteerCreate, volunteerPatch } from "../../shared/volunteer.ts";
import { ApiError, callerOf, notFound, parseBody, requireCoordinator, requireUser } from "../http.ts";
import { loadAll, serialized, type VolunteerRow } from "../store.ts";
import { signupOut, volunteerOut } from "../present.ts";

export function volunteersRouter(db: Db): Router {
  const r = Router();

  async function findVolunteer(id: string): Promise<VolunteerRow> {
    const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
    if (!row) throw notFound("volunteer");
    return row;
  }

  async function present(v: VolunteerRow) {
    const { shs, sgs } = await loadAll(db);
    return volunteerOut(v, shs, sgs);
  }

  r.get("/", async (_req, res) => {
    const { vols, shs, sgs } = await loadAll(db);
    const sorted = [...vols].sort((a, b) => a.fullName.localeCompare(b.fullName));
    res.json(sorted.map((v) => volunteerOut(v, shs, sgs)));
  });

  r.get("/:id", async (req, res) => {
    res.json(await present(await findVolunteer(req.params.id)));
  });

  r.post("/", async (req, res) => {
    const caller = callerOf(req);
    const me = requireUser(caller);
    const input = parseBody(volunteerCreate, req.body);
    if (!caller.coordinator && input.userName !== me) {
      throw new ApiError(403, "you may only add yourself, under your own user name");
    }
    const row = await serialized(async () => {
      const [taken] = await db.select().from(volunteers).where(eq(volunteers.userName, input.userName));
      if (taken) throw new ApiError(409, "that user name is already taken");
      const created: VolunteerRow = {
        id: randomUUID(),
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ? input.email : null,
        userName: input.userName,
      };
      await db.insert(volunteers).values(created);
      return created;
    });
    res.status(201).json(await present(row));
  });

  r.patch("/:id", async (req, res) => {
    requireCoordinator(callerOf(req));
    const current = await findVolunteer(req.params.id);
    const input = parseBody(volunteerPatch, req.body);
    const updated = await serialized(async () => {
      if (input.userName !== undefined && input.userName !== current.userName) {
        const [taken] = await db.select().from(volunteers).where(eq(volunteers.userName, input.userName));
        if (taken) throw new ApiError(409, "that user name is already taken");
      }
      const changes = {
        fullName: input.fullName ?? current.fullName,
        phone: input.phone ?? current.phone,
        email: input.email !== undefined ? input.email || null : current.email,
        userName: input.userName ?? current.userName,
      };
      await db.update(volunteers).set(changes).where(eq(volunteers.id, current.id));
      return { ...current, ...changes };
    });
    res.json(await present(updated));
  });

  r.delete("/:id", async (req, res) => {
    requireCoordinator(callerOf(req));
    const current = await findVolunteer(req.params.id);
    await serialized(async () => {
      // Removing a volunteer removes their sign-ups too.
      await db.delete(signups).where(eq(signups.volunteerId, current.id));
      await db.delete(volunteers).where(eq(volunteers.id, current.id));
    });
    res.status(204).end();
  });

  r.get("/:id/signups", async (req, res) => {
    await findVolunteer(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.volunteerId, req.params.id));
    res.json(rows.map(signupOut));
  });

  return r;
}
