import express from "express";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The UI build that `npm run build` writes (vite outDir: dist/web).
const webDist = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/, with index.html for any client route that has no file extension.
export function mountUi(app: express.Express): void {
  app.use("/ui", express.static(webDist));
  app.get(/^\/ui(?:\/.*)?$/, (req, res, next) => {
    if (extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(join(webDist, "index.html"), (err) => {
      if (err) {
        next(err);
      }
    });
  });
}
