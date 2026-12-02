import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { authorsRouter } from "./authors.ts";
import { postsRouter } from "./posts.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/authors", authorsRouter(db));
  app.use("/posts", postsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(err);
    const message =
      status === 500
        ? "Internal server error"
        : err?.type === "entity.parse.failed"
          ? "Request body is not valid JSON"
          : String(err?.message ?? "Error");
    res.status(status).json({ error: message });
  };
  app.use(onError);

  return app;
}
