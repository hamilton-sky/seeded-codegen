import express, { type Express } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The UI build made by `npm run build`.
const webDist = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function mountUi(app: Express): void {
  app.use("/ui", express.static(webDist, { index: "index.html" }));
  // Client routes (no file extension) get index.html so the router can take over.
  app.get(/^\/ui(\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(path.join(webDist, "index.html"), (err) => {
      if (err) next(err);
    });
  });
}
