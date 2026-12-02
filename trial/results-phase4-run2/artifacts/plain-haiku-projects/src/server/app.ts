import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { createProjectsRouter } from "./projects.ts";
import { createTasksRouter } from "./tasks.ts";
import { mountUi } from "./static.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/projects", createProjectsRouter(db));
  app.use("/tasks", createTasksRouter(db));
  mountUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Body-parser errors (malformed JSON, too large) carry a 4xx status of their own.
    const status = (err as { status?: unknown } | null)?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const message = err instanceof Error ? err.message : "invalid request";
      res.status(status).json({ error: `bad request: ${message}` });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
