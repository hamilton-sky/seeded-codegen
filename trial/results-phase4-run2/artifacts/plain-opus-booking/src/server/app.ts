import express from "express";
import type { Db } from "../db/client.ts";
import { bookingsRouter } from "./bookings.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";
import { createLock } from "./lock.ts";
import { roomsRouter } from "./rooms.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  const lock = createLock();

  app.use(express.json());
  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/rooms", roomsRouter(db, lock));
  app.use("/bookings", bookingsRouter(db, lock));
  app.use("/ui", uiRouter());
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
