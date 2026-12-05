import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { mountUi } from "./serve-ui.ts";
import { roomsRouter } from "./rooms.ts";
import { sessionsRouter } from "./sessions.ts";
import { speakersRouter } from "./speakers.ts";

export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  mountUi(app);

  app.use("/speakers", speakersRouter(db));
  app.use("/rooms", roomsRouter(db));
  app.use("/sessions", sessionsRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (typeof err === "object" && err !== null && "status" in err) {
      const status = err.status;
      if (typeof status === "number" && status >= 400 && status < 500) {
        res.status(status).json({ error: err instanceof Error ? err.message : "Bad request" });
        return;
      }
    }
    if (typeof err === "object" && err !== null && "code" in err && err.code === "23505") {
      res.status(409).json({ error: "that value is already in use" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
