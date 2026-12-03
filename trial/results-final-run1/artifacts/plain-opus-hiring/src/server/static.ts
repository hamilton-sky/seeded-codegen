import express, { Router } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI (dist/web) and index.html for every client route under /ui/. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.get("/{*rest}", (req, res, next) => {
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next();
    });
  });
  return router;
}
