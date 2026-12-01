import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { authorsRouter } from "./authors.ts";
import { postsRouter } from "./posts.ts";
import { webRouter } from "./web.ts";
import { errorHandler, unknownRoute } from "./errors.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/authors", authorsRouter(db));
  app.use("/posts", postsRouter(db));
  app.use("/ui", webRouter());

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
