import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";

// The UI built by `npm run build` (vite's outDir).
const webDist = fileURLToPath(new URL("../../dist/web", import.meta.url));

// Serves the built UI under /ui/, with index.html for every client route (paths without a file extension).
export function mountUi(app: Express): void {
  app.use("/ui", express.static(webDist));
  app.get(/^\/ui(\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(path.join(webDist, "index.html"));
  });
}
