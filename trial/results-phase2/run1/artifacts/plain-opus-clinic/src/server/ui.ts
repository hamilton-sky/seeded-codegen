import express from "express";
import type { Router } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web, and index.html for every client route. */
export function uiRouter(): Router {
  const r = express.Router();
  r.use(express.static(dist, { index: "index.html" }));
  r.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path)) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(dist, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return r;
}
