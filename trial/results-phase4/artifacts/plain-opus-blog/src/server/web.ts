import express, { Router } from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web/, with index.html for client routes. */
export function webRouter(): Router {
  const router = Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next();
    });
  });
  return router;
}
