import express from "express";
import type { ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { organisationsRouter } from "./organisations.ts";
import { proposalsRouter } from "./proposals.ts";
import { reviewersRouter } from "./reviewers.ts";
import { reviewsRouter } from "./reviews.ts";
import { serveUi } from "./ui.ts";

function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = (err ?? {}) as { type?: string; status?: number; message?: string };
  if (e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON" });
    return;
  }
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message || "Bad request" });
    return;
  }
  const code = pgCode(err);
  if (code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  if (code === "23503") {
    res.status(409).json({ error: "That row is still in use" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/organisations", organisationsRouter(db));
  app.use("/reviewers", reviewersRouter(db));
  app.use("/proposals", proposalsRouter(db));
  app.use("/reviews", reviewsRouter(db));

  serveUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);
  return app;
}
