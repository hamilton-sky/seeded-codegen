import path from "node:path";
import express from "express";

/** The built UI, written by `npm run build`. */
export const webRoot = path.resolve(import.meta.dirname, "../../dist/web");

/** Serves the built UI under /ui/: the files as they are, and index.html for every other client route. */
export function uiRouter() {
  const router = express.Router();
  router.use(express.static(webRoot, { index: false }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webRoot, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
