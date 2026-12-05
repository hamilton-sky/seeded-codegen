import { Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { rooms, sessions } from "../db/schema.ts";
import { roomCreateSchema, roomPatchSchema, type Room } from "../shared/rooms.ts";
import { conflict, exclusive, notFound, parseBody } from "./http.ts";

export function roomsRouter(db: Db): Router {
  const router = Router();

  async function load(id: string): Promise<Room> {
    const [row] = await db.select().from(rooms).where(eq(rooms.id, id));
    if (!row) throw notFound(`Room ${id} not found`);
    return row;
  }

  async function assertNameFree(name: string, exceptId?: string) {
    const [taken] = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(sql`lower(${rooms.name}) = lower(${name})`);
    if (taken && taken.id !== exceptId) throw conflict(`A room named "${name}" already exists`);
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(rooms).orderBy(asc(rooms.name)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(roomCreateSchema, req.body);
    const room = await exclusive(async () => {
      await assertNameFree(input.name);
      const [row] = await db
        .insert(rooms)
        .values({ id: randomUUID(), ...input })
        .returning();
      return row;
    });
    res.status(201).json(room);
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const room = await exclusive(async () => {
      await load(req.params.id);
      const input = parseBody(roomPatchSchema, req.body);
      if (input.name !== undefined) await assertNameFree(input.name, req.params.id);
      if (Object.keys(input).length === 0) return load(req.params.id);
      const [row] = await db.update(rooms).set(input).where(eq(rooms.id, req.params.id)).returning();
      return row;
    });
    res.json(room);
  });

  router.delete("/:id", async (req, res) => {
    await exclusive(async () => {
      const room = await load(req.params.id);
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(sessions)
        .where(eq(sessions.roomId, room.id));
      if (n > 0) throw conflict(`Room "${room.name}" has ${n} session${n === 1 ? "" : "s"} and can't be removed`);
      await db.delete(rooms).where(eq(rooms.id, room.id));
    });
    res.status(204).end();
  });

  return router;
}
