import express, { type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { errorHandler } from "./errors.ts";
import { roomsRouter } from "./routes/rooms.ts";
import { sessionsRouter } from "./routes/sessions.ts";
import { speakersRouter } from "./routes/speakers.ts";
import { mountUi } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req: Request, res: Response) => {
    res.redirect("/ui/");
  });

  app.use("/speakers", speakersRouter(db));
  app.use("/rooms", roomsRouter(db));
  app.use("/sessions", sessionsRouter(db));

  mountUi(app);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);
  return app;
}
