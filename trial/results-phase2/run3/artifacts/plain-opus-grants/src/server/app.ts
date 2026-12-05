import { existsSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { organisationsRouter } from "./organisations.ts";
import { proposalsRouter } from "./proposals.ts";
import { reviewersRouter } from "./reviewers.ts";
import { reviewsRouter } from "./reviews.ts";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));

  app.use("/organisations", organisationsRouter(db));
  app.use("/reviewers", reviewersRouter(db));
  app.use("/proposals", proposalsRouter(db));
  app.use("/reviews", reviewsRouter(db));

  // The built UI, and index.html for every client route under /ui.
  app.use("/ui", express.static(webDir, { index: "index.html" }));
  app.use("/ui", (req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || extname(req.path)) return next();
    const index = `${webDir}/index.html`;
    if (!existsSync(index)) return next(new HttpError(404, "The UI has not been built; run npm run build"));
    res.sendFile(index);
  });

  app.use((req, _res, next) => next(new HttpError(404, `No route for ${req.method} ${req.path}`)));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
    if (status >= 400 && status < 500) {
      const message = err?.type === "entity.parse.failed" ? "The request body is not valid JSON" : String(err?.message ?? "Bad request");
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server" });
  };
  app.use(onError);
  return app;
}
