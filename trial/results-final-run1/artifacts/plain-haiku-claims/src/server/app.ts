import express, { type ErrorRequestHandler } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { assessmentsRouter } from "./assessments.ts";
import { claimItemsRouter } from "./claim-items.ts";
import { claimsRouter } from "./claims.ts";
import { HttpError } from "./errors.ts";
import { policiesRouter } from "./policies.ts";

const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { status?: unknown; type?: unknown; message?: unknown };
  if (e.type === "entity.parse.failed" || e.type === "entity.too.large") {
    res.status(400).json({ error: "the request body is not valid JSON" });
    return;
  }
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: typeof e.message === "string" ? e.message : "bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
};

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/policies", policiesRouter(db));
  app.use("/claims", claimsRouter(db));
  app.use("/claim-items", claimItemsRouter(db));
  app.use("/assessments", assessmentsRouter(db));

  // The built UI: static files, then index.html for any client route without a file extension.
  const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);
  return app;
}
