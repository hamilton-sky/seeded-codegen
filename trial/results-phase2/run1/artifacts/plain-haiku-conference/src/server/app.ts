import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { roomsRouter } from "./rooms.ts";
import { sessionsRouter } from "./sessions.ts";
import { speakersRouter } from "./speakers.ts";
import { uiRouter } from "./ui.ts";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Body must be valid JSON" });
    return;
  }
  const status = typeof err?.status === "number" && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "Internal server error" : String(err?.message ?? "Bad request") });
};

export function createApp(db: Db) {
  const app = express();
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
