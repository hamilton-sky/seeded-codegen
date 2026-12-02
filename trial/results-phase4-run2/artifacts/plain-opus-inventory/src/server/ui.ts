import path from "node:path";
import express, { Router } from "express";

/** Serves the built UI from dist/web under /ui, with index.html for client routes. */
export function uiRouter(distDir = path.join(import.meta.dirname, "../../dist/web")) {
  const router = Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(distDir, "index.html"), (err) => {
      if (err) next();
    });
  });
  return router;
}
