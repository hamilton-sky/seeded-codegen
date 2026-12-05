import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { Express } from "express";

export const webDist = path.resolve(import.meta.dirname, "../../dist/web");

/** Serves the built UI from dist/web/ under /ui/, with index.html for client routes. */
export function serveUi(app: Express) {
  const indexFile = path.join(webDist, "index.html");
  app.use("/ui", express.static(webDist, { index: "index.html" }));
  app.use("/ui", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    if (!fs.existsSync(indexFile)) {
      res.status(404).json({ error: "The UI has not been built: run npm run build" });
      return;
    }
    res.sendFile(indexFile);
  });
}
