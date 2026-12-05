import express from "express";
import path from "node:path";

export const webDir = path.resolve(import.meta.dirname, "../../dist/web");

/** Serves the built UI from dist/web/, with index.html for every client route. */
export function uiRouter(): express.Router {
  const router = express.Router();
  router.use(express.static(webDir));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(webDir, "index.html"));
  });
  return router;
}
