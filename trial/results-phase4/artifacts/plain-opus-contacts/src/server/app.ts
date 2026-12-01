import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { contactsRouter } from "./contacts.ts";
import { errorHandler, HttpError } from "./errors.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/contacts", contactsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, _res, next) => next(new HttpError(404, "Not found")));
  app.use(errorHandler);
  return app;
}
