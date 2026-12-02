import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { projects, tasks } from "../db/schema.ts";
import { createProjectSchema } from "../shared/projects.ts";
import { conflict, notFound, parseBody } from "./errors.ts";

export function createProjectsRouter(db: Db): Router {
  const router = Router();

  async function findProject(id: string) {
    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) throw notFound("project");
    return project;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(projects));
  });

  // A `status` sent here is ignored: every new project starts open.
  router.post("/", async (req, res) => {
    const input = parseBody(createProjectSchema, req.body);
    const [created] = await db
      .insert(projects)
      .values({ id: randomUUID(), name: input.name })
      .returning();
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findProject(req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await db.transaction(async (tx) => {
      const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).limit(1);
      if (!project) throw notFound("project");
      const [child] = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, id)).limit(1);
      if (child) throw conflict("project still has tasks; delete them first");
      await tx.delete(projects).where(eq(projects.id, id));
    });
    res.status(204).end();
  });

  router.get("/:id/tasks", async (req, res) => {
    const project = await findProject(req.params.id);
    res.json(await db.select().from(tasks).where(eq(tasks.projectId, project.id)));
  });

  router.post("/:id/close", async (req, res) => {
    const id = req.params.id;
    const closed = await db.transaction(async (tx) => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
      if (!project) throw notFound("project");
      if (project.status === "closed") throw conflict("project is already closed");
      const [unfinished] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.projectId, id), ne(tasks.status, "done")))
        .limit(1);
      if (unfinished) throw conflict("project has tasks that are not done");
      const [updated] = await tx
        .update(projects)
        .set({ status: "closed" })
        .where(eq(projects.id, id))
        .returning();
      return updated;
    });
    res.json(closed);
  });

  router.post("/:id/reopen", async (req, res) => {
    const id = req.params.id;
    const reopened = await db.transaction(async (tx) => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, id)).limit(1);
      if (!project) throw notFound("project");
      if (project.status === "open") throw conflict("project is already open");
      const [updated] = await tx
        .update(projects)
        .set({ status: "open" })
        .where(eq(projects.id, id))
        .returning();
      return updated;
    });
    res.json(reopened);
  });

  return router;
}
