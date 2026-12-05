import express, { type Express } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const distDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/. Any GET under /ui without a file extension gets
// index.html, so the client router can open each route directly.
export function mountUi(app: Express): void {
  app.use("/ui", express.static(distDir));
  app.use("/ui", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    res.sendFile(path.join(distDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
}
