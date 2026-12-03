import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { applicationsRouter } from "./applications.ts";
import { candidatesRouter } from "./candidates.ts";
import { createHrNotifier, type HrNotifier } from "./hr.ts";
import { HttpError } from "./http.ts";
import { interviewsRouter } from "./interviews.ts";
import { openingsRouter } from "./openings.ts";
import { uiRouter } from "./static.ts";

export function createApp(db: Db, options: { notifyHr?: HrNotifier } = {}) {
  const notifyHr = options.notifyHr ?? createHrNotifier();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/openings", openingsRouter(db));
  app.use("/candidates", candidatesRouter(db));
  app.use("/applications", applicationsRouter(db, notifyHr));
  app.use("/interviews", interviewsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e?.type === "entity.parse.failed") {
      res.status(400).json({ error: "The request body is not valid JSON" });
      return;
    }
    if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
