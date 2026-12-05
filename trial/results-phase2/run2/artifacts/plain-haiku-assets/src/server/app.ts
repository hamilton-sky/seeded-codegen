import express, { type ErrorRequestHandler } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { ApiError } from "./http.ts";
import { laptopsRouter } from "./laptops.ts";
import { licencesRouter } from "./licences.ts";
import { peopleRouter } from "./people.ts";
import { seatsRouter } from "./seats.ts";

const WEB_DIR = fileURLToPath(new URL("../../dist/web/", import.meta.url));

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const status = typeof err?.status === "number" ? err.status : 500;
  if (status < 500) {
    res.status(status).json({ error: status === 400 ? "request body is not valid JSON" : "bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
};

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/people", peopleRouter(db));
  app.use("/laptops", laptopsRouter(db));
  app.use("/licences", licencesRouter(db));
  app.use("/licence-seats", seatsRouter(db));

  app.use("/ui", express.static(WEB_DIR));
  app.get(/^\/ui(\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(WEB_DIR, "index.html"), (err) => {
      if (err) res.status(404).json({ error: "the UI has not been built (run npm run build)" });
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);
  return app;
}
