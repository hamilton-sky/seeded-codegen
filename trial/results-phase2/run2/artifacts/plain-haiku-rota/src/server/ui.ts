import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router, type NextFunction, type Request, type Response } from "express";

const dist = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/: files as they are, and index.html for client routes.
export function serveUi(): Router {
  const r = Router();
  r.use(express.static(dist));
  r.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    res.sendFile(path.join(dist, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return r;
}
