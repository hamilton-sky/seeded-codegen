import express from "express";
import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { booksRouter } from "./books.ts";
import { serveUi } from "./ui.ts";

export function createApp(db: Db): express.Express {
  const app = express();

  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/books", booksRouter(db));

  serveUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Body-parser failures (invalid JSON, body too large) carry a 4xx status.
    const status = typeof err === "object" && err !== null && "status" in err ? err.status : undefined;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(400).json({ error: "bad request: body could not be read as JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
