import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { booksRouter } from "./books.ts";
import { errorHandler, notFound } from "./errors.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/books", booksRouter(db));
  app.use("/ui", uiRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
