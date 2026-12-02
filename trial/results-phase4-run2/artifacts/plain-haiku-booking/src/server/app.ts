import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { bookingsRouter } from "./bookings.ts";
import { HttpError } from "./http.ts";
import { roomsRouter } from "./rooms.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/ui", uiRouter());

  app.use(express.json());
  app.use("/rooms", roomsRouter(db));
  app.use("/bookings", bookingsRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);
  return app;
}

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Body-parser errors (malformed JSON, too large) carry a 4xx status.
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(400).json({ error: "bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
}
