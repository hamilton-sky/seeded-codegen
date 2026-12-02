import path from "node:path";
import express, { Router } from "express";

export const webRoot = path.resolve(import.meta.dirname, "../../dist/web");

/** Serves the built UI from dist/web/, and index.html for client routes. */
export function webRouter(): Router {
  const router = Router();
  router.use(express.static(webRoot, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    res.sendFile(path.join(webRoot, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
