import express from "express";
import fs from "node:fs";
import path from "node:path";

const webDir = path.resolve(import.meta.dirname, "../../dist/web");

/** Serves the built UI from dist/web/, and index.html for every client route under /ui/. */
export function uiRouter() {
  const router = express.Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path) !== "") {
      next();
      return;
    }
    const index = path.join(webDir, "index.html");
    if (!fs.existsSync(index)) {
      res.status(404).json({ error: "The UI is not built: run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
