import express from "express";
import type { DB } from "../db/client.ts";
import { errorHandler } from "./http.ts";
import { roomsRouter } from "./rooms.ts";
import { sessionsRouter } from "./sessions.ts";
import { speakersRouter } from "./speakers.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: DB) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/speakers", speakersRouter(db));
  app.use("/rooms", roomsRouter(db));
  app.use("/sessions", sessionsRouter(db));
  app.use("/ui", uiRouter());
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);
  return app;
}
