import express, { type Router as ExpressRouter } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { todos } from "../db/schema.ts";
import { createTodoSchema, replaceTodoSchema } from "../shared/todo.ts";
import { sendBadRequest, sendNotFound, zodDetail } from "./errors.ts";

export function todosRouter(db: Db): ExpressRouter {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(todos);
    res.status(200).json(rows);
  });

  router.post("/", async (req, res) => {
    const parsed = createTodoSchema.safeParse(req.body);
    if (!parsed.success) {
      sendBadRequest(res, zodDetail(parsed.error));
      return;
    }
    const [row] = await db
      .insert(todos)
      .values({
        id: randomUUID(),
        title: parsed.data.title,
        completed: parsed.data.completed,
      })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(todos).where(eq(todos.id, req.params.id));
    if (!row) {
      sendNotFound(res);
      return;
    }
    res.status(200).json(row);
  });

  router.put("/:id", async (req, res) => {
    const parsed = replaceTodoSchema.safeParse(req.body);
    if (!parsed.success) {
      sendBadRequest(res, zodDetail(parsed.error));
      return;
    }
    const [row] = await db
      .update(todos)
      .set({ title: parsed.data.title, completed: parsed.data.completed })
      .where(eq(todos.id, req.params.id))
      .returning();
    if (!row) {
      sendNotFound(res);
      return;
    }
    res.status(200).json(row);
  });

  router.delete("/:id", async (req, res) => {
    const removed = await db
      .delete(todos)
      .where(eq(todos.id, req.params.id))
      .returning({ id: todos.id });
    if (removed.length === 0) {
      sendNotFound(res);
      return;
    }
    res.status(204).end();
  });

  return router;
}
