import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError, Mutex } from "./http.ts";
import type { Ctx } from "./context.ts";
import { speakersRouter } from "./speakers.ts";
import { roomsRouter } from "./rooms.ts";
import { sessionsRouter } from "./sessions.ts";
import { uiRouter } from "./static.ts";

export function createApp(db: Db) {
  const ctx: Ctx = { db, lock: new Mutex() };
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/speakers", speakersRouter(ctx));
  app.use("/rooms", roomsRouter(ctx));
  app.use("/sessions", sessionsRouter(ctx));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e && e.type === "entity.parse.failed") {
      res.status(400).json({ error: "The request body is not valid JSON" });
      return;
    }
    if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
