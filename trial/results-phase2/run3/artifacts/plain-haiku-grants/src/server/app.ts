import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { organisationsRouter } from "./organisations.ts";
import { proposalsRouter } from "./proposals.ts";
import { reviewersRouter } from "./reviewers.ts";
import { reviewsRouter } from "./reviews.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/organisations", organisationsRouter(db));
  app.use("/reviewers", reviewersRouter(db));
  app.use("/proposals", proposalsRouter(db));
  app.use("/reviews", reviewsRouter(db));

  // The built UI under /ui/; every extensionless path is a client route.
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next();
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = (err as { status?: unknown })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const parseFailed = (err as { type?: string }).type === "entity.parse.failed";
      res.status(status).json({ error: parseFailed ? "Request body is not valid JSON" : "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
