import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { todosRouter } from "./todos.ts";
import { mountUi } from "./ui.ts";

export function createApp(db: Db): express.Express {
  const app = express();

  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/todos", todosRouter(db));

  mountUi(app);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not found" });
  });

  const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = statusOf(err);
    if (status >= 400 && status < 500) {
      const message = status === 404 ? "not found" : "bad request: malformed request body";
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal server error" });
  };
  app.use(errorHandler);

  return app;
}

function statusOf(err: unknown): number {
  if (typeof err === "object" && err !== null && "status" in err && typeof err.status === "number") {
    return err.status;
  }
  return 500;
}
