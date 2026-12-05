import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

/** Serves the built UI (dist/web) and index.html for every client route without a file extension. */
export function uiRouter() {
  const router = express.Router();
  router.use(express.static(webDir, { index: false }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
