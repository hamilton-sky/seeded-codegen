import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { contractsRouter } from "./contracts.ts";
import { HttpError } from "./errors.ts";
import { filesRouter } from "./files.ts";
import { suppliersRouter } from "./suppliers.ts";

const distDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

function mountUi(app: express.Express): void {
  app.use("/ui", express.static(distDir));
  // Any path under /ui without a file extension is a client route: serve index.html.
  app.get(/^\/ui(\/.*)?$/, (req: Request, res: Response, next: NextFunction) => {
    if (path.extname(req.path)) return next();
    const index = path.join(distDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "The UI is not built; run npm run build" });
      return;
    }
    res.sendFile(index, (err) => {
      if (err) next(err);
    });
  });
}

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req: Request, res: Response) => {
    res.redirect("/ui/");
  });

  app.use("/suppliers", suppliersRouter(db));
  app.use("/contracts", contractsRouter(db));
  app.use("/files", filesRouter(db));

  mountUi(app);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json(err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
      return;
    }
    const status = (err as { status?: unknown })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: (err as Error).message || "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
