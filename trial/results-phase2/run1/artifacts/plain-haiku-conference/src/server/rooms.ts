import { randomUUID } from "node:crypto";
import express from "express";
import { asc, eq } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { rooms, sessions } from "../db/schema.ts";
import { roomCreate, roomPatch } from "../shared/rooms.ts";
import { badRequest, conflict, firstIssue, notFound, paging, parseBody } from "./http.ts";
import { toRoom } from "./serialize.ts";

async function findRoom(tx: Tx, id: string) {
  const [row] = await tx.select().from(rooms).where(eq(rooms.id, id));
  if (!row) throw notFound("Room not found");
  return row;
}

async function assertNameFree(tx: Tx, name: string, exceptId: string | null) {
  const rows = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.name, name));
  if (rows.some((r) => r.id !== exceptId)) throw conflict("That room name is already taken");
}

export function roomsRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = paging(req.query as Record<string, unknown>);
    const all = await db.transaction(async (tx) =>
      (await tx.select().from(rooms).orderBy(asc(rooms.name), asc(rooms.id))).map(toRoom),
    );
    res.json({ items: all.slice(offset, offset + limit), total: all.length });
  });

  router.post("/", async (req, res) => {
    const input = parseBody(roomCreate, req.body);
    const created = await db.transaction(async (tx) => {
      await assertNameFree(tx, input.name, null);
      const [row] = await tx
        .insert(rooms)
        .values({ id: randomUUID(), name: input.name, capacity: input.capacity })
        .returning();
      return toRoom(row);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    const row = await db.transaction((tx) => findRoom(tx, req.params.id));
    res.json(toRoom(row));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const patch = parseBody(roomPatch, req.body);
    const updated = await db.transaction(async (tx) => {
      const current = await findRoom(tx, id);
      const merged = roomCreate.safeParse({ name: current.name, capacity: current.capacity, ...patch });
      if (!merged.success) throw badRequest(firstIssue(merged.error));
      await assertNameFree(tx, merged.data.name, id);
      const [row] = await tx
        .update(rooms)
        .set({ name: merged.data.name, capacity: merged.data.capacity })
        .where(eq(rooms.id, id))
        .returning();
      return toRoom(row);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await db.transaction(async (tx) => {
      await findRoom(tx, id);
      const [used] = await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.roomId, id)).limit(1);
      if (used) throw conflict("This room has sessions, so it can't be removed");
      await tx.delete(rooms).where(eq(rooms.id, id));
    });
    res.status(204).end();
  });

  return router;
}
