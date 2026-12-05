import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Router } from "express";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI (dist/web) under /ui, and index.html for every client route. */
export function uiRouter(): Router {
  const router = express.Router();
  router.use(express.static(webDir));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err && !res.headersSent) next();
    });
  });
  return router;
}
