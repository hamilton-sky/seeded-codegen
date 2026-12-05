import express,{ type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { commentsRouter } from "./comments.ts";
import { filesRouter } from "./files.ts";
import { HttpError } from "./http.ts";
import { locationsRouter } from "./locations.ts";
import { uiRouter } from "./ui.ts";
import { workOrdersRouter } from "./work-orders.ts";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON" });
    return;
  }
  if (typeof err === "object" && err !== null && "status" in err && typeof err.status === "number" && err.status < 500) {
    res.status(err.status).json({ error: "The request could not be handled" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
};

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/locations", locationsRouter(db));
  app.use("/work-orders", workOrdersRouter(db));
  app.use("/comments", commentsRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);
  return app;
}
