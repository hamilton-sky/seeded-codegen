import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { projects, tasks } from "../db/schema.ts";
import { canMove, createTaskSchema, isTaskStatus, updateTaskSchema, type TaskStatus } from "../shared/tasks.ts";
import { badRequest, conflict, notFound, parseBody } from "./errors.ts";

export function createTasksRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(tasks));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(createTaskSchema, req.body);
    // A valid `status` is ignored (every task starts todo); an invalid one is bad input.
    const sent = (req.body as { status?: unknown }).status;
    if (sent !== undefined && !isTaskStatus(sent)) {
      throw badRequest("status must be todo, doing or done");
    }
    const created = await db.transaction(async (tx) => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
      if (!project) throw badRequest("project does not exist");
      if (project.status === "closed") throw conflict("project is closed; reopen it to add tasks");
      const [row] = await tx
        .insert(tasks)
        .values({ id: randomUUID(), projectId: input.projectId, title: input.title, status: "todo" })
        .returning();
      return row;
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    const [task] = await db.select().from(tasks).where(eq(tasks.id, req.params.id)).limit(1);
    if (!task) throw notFound("task");
    res.json(task);
  });

  // A refused status change leaves the task untouched, title included.
  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const input = parseBody(updateTaskSchema, req.body);
    if (input.title === undefined && input.status === undefined) {
      throw badRequest("send a title and/or a status to change");
    }
    const updated = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!current) throw notFound("task");
      const changes: { title?: string; status?: TaskStatus } = {};
      if (input.title !== undefined) changes.title = input.title;
      if (input.status !== undefined) {
        const from = current.status as TaskStatus;
        if (!canMove(from, input.status)) {
          throw conflict(`a task cannot move from ${from} to ${input.status}`);
        }
        changes.status = input.status;
      }
      const [row] = await tx.update(tasks).set(changes).where(eq(tasks.id, id)).returning();
      return row;
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db
      .delete(tasks)
      .where(eq(tasks.id, req.params.id))
      .returning({ id: tasks.id });
    if (deleted.length === 0) throw notFound("task");
    res.status(204).end();
  });

  return router;
}
