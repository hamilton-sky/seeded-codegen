import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Router } from "express";

export const defaultDistDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI: the files in dist/web, and index.html for every client route. */
export function uiRouter(distDir: string = defaultDistDir): Router {
  const router = express.Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, "index.html"), (err) => {
      if (err) next();
    });
  });
  return router;
}
