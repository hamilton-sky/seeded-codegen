import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Router } from "express";

const distDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

/** Serves the built UI from dist/web/, with index.html for every client route. */
export function uiRouter() {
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
