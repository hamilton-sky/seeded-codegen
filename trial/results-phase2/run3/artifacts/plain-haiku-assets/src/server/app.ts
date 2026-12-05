import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { laptopsRouter } from "./laptops.ts";
import { licencesRouter } from "./licences.ts";
import { ApiError } from "./http.ts";
import { peopleRouter } from "./people.ts";
import { seatsRouter } from "./seats.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ApiError) {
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

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/people", peopleRouter(db));
  app.use("/laptops", laptopsRouter(db));
  app.use("/licences", licencesRouter(db));
  app.use("/licence-seats", seatsRouter(db));

  // The built UI. Files are served as they are; any other path without an extension gets index.html.
  app.use("/ui", express.static(webDir, { index: false }));
  app.get(/^\/ui(\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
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
