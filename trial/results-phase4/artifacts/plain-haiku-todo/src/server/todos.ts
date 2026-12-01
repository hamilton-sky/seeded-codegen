import express from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { todos } from "../db/schema.ts";
import { createTodoSchema, replaceTodoSchema } from "../shared/todo.ts";
import { notFound, parseBody } from "./errors.ts";

export function todosRouter(db: Db): express.Router {
  const router = express.Router();

  async function findOrNotFound(id: string) {
    const [row] = await db.select().from(todos).where(eq(todos.id, id));
    if (!row) {
      throw notFound();
    }
    return row;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(todos));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(createTodoSchema, req.body);
    const [row] = await db
      .insert(todos)
      .values({ id: randomUUID(), title: input.title, completed: input.completed })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findOrNotFound(req.params.id));
  });

  router.put("/:id", async (req, res) => {
    const input = parseBody(replaceTodoSchema, req.body);
    const [row] = await db
      .update(todos)
      .set({ title: input.title, completed: input.completed })
      .where(eq(todos.id, req.params.id))
      .returning();
    if (!row) {
      throw notFound();
    }
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const [row] = await db
      .delete(todos)
      .where(eq(todos.id, req.params.id))
      .returning({ id: todos.id });
    if (!row) {
      throw notFound();
    }
    res.json({ id: row.id, deleted: true });
  });

  return router;
}
