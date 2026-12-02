import express, { type Express } from "express";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/. Paths without a file extension get index.html,
// so client routes work when opened directly.
export function mountWeb(app: Express): void {
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req, res, next) => {
    if (extname(req.path) !== "") return next();
    res.sendFile(join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
}
