import express from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { organisationsRouter } from "./organisations.ts";
import { proposalsRouter } from "./proposals.ts";
import { reviewersRouter } from "./reviewers.ts";
import { reviewsRouter } from "./reviews.ts";
import { uiRouter } from "./static.ts";

/** Runs changing requests one at a time, so rule checks (three scores, one each) cannot race. */
function serialWrites(): RequestHandler {
  let chain: Promise<void> = Promise.resolve();
  return (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      next();
      return;
    }
    const prev = chain;
    let release: () => void = () => {};
    chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    void prev.then(() => {
      res.once("finish", release);
      res.once("close", release);
      next();
    });
  };
}

const onError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = (err ?? {}) as { status?: number; statusCode?: number; code?: string; message?: string; type?: string };
  if (e.code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  const status = e.status ?? e.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    const message = e.type === "entity.parse.failed" ? "The request body is not valid JSON" : e.message || "Bad request";
    res.status(status).json({ error: status === 404 ? "Not found" : message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
};

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use(serialWrites());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/organisations", organisationsRouter(db));
  app.use("/reviewers", reviewersRouter(db));
  app.use("/proposals", proposalsRouter(db));
  app.use("/reviews", reviewsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(onError);
  return app;
}
