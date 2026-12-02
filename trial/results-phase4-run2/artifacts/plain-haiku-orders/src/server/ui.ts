import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";

const distDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/, with index.html for every client route (a path with no file extension).
export function serveUi(app: Express): void {
  app.use("/ui", express.static(distDir));
  app.use("/ui", (req, res, next) => {
    if ((req.method === "GET" || req.method === "HEAD") && extname(req.path) === "") {
      res.sendFile(join(distDir, "index.html"), (err) => {
        if (err) next(err);
      });
      return;
    }
    next();
  });
}
