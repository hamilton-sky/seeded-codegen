import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "node:path";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { laptopsRouter } from "./laptops.ts";
import { licencesRouter } from "./licences.ts";
import { peopleRouter } from "./people.ts";
import { seatsRouter } from "./seats.ts";

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { status?: unknown; message?: unknown };
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: String(e.message) });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
}

/** The API at the root, and the built UI under /ui/. */
export function createApp(db: Db, distDir: string) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/people", peopleRouter(db));
  app.use("/laptops", laptopsRouter(db));
  app.use("/licences", licencesRouter(db));
  app.use("/licence-seats", seatsRouter(db));

  app.use("/ui", express.static(distDir, { index: false }));
  // Client routes: index.html for any path under /ui/ with no file extension.
  app.get(/^\/ui(?:\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(path.join(distDir, "index.html"), (err) => {
      if (err) res.status(404).json({ error: "the UI is not built; run npm run build" });
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);

  return app;
}
