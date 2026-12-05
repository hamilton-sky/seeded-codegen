import { Router } from "express";
import { and, asc, count, eq, ne } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { rooms, sessions } from "../../db/schema.ts";
import { roomInput } from "../../shared/rooms.ts";
import { HttpError, parseBody, serialize } from "../errors.ts";

function dto(row: typeof rooms.$inferSelect) {
  return { id: row.id, name: row.name, capacity: row.capacity };
}

async function findRoom(db: Db, id: string) {
  const [row] = await db.select().from(rooms).where(eq(rooms.id, id));
  if (!row) throw new HttpError(404, "Room not found");
  return row;
}

async function assertNameFree(db: Db, name: string, selfId?: string) {
  const [taken] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.name, name), selfId ? ne(rooms.id, selfId) : undefined));
  if (taken) throw new HttpError(409, "A room with that name already exists");
}

export function roomsRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (_req, res) => {
    const rows = await db.select().from(rooms).orderBy(asc(rooms.name));
    res.json(rows.map(dto));
  });

  r.post(
    "/",
    (req, res, next) =>
      void serialize(async () => {
        const input = parseBody(roomInput, req.body);
        await assertNameFree(db, input.name);
        const [row] = await db.insert(rooms).values(input).returning();
        res.status(201).json(dto(row));
      }).catch(next),
  );

  r.get("/:id", async (req, res) => {
    res.json(dto(await findRoom(db, req.params.id)));
  });

  r.patch(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findRoom(db, req.params.id);
        const input = parseBody(roomInput, { ...dto(current), ...req.body });
        await assertNameFree(db, input.name, current.id);
        const [row] = await db.update(rooms).set(input).where(eq(rooms.id, current.id)).returning();
        res.json(dto(row));
      }).catch(next),
  );

  r.delete(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const room = await findRoom(db, req.params.id);
        const [{ n }] = await db.select({ n: count() }).from(sessions).where(eq(sessions.roomId, room.id));
        if (Number(n) > 0) throw new HttpError(409, "A room that has sessions can't be removed");
        await db.delete(rooms).where(eq(rooms.id, room.id));
        res.status(204).end();
      }).catch(next),
  );

  return r;
}
