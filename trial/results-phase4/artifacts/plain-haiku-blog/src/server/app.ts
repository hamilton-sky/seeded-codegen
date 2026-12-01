import express from "express";
import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.ts";
import { authorsRouter } from "./authors.ts";
import { postsRouter } from "./posts.ts";
import { sendError } from "./http.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");

  app.get("/", (_req: Request, res: Response) => {
    res.redirect("/ui/");
  });

  app.use(express.json());
  app.use("/authors", authorsRouter(db));
  app.use("/posts", postsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "not found");
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: unknown; message?: unknown };
    const status = typeof e.status === "number" && e.status >= 400 && e.status < 500 ? e.status : 500;
    if (status === 500) {
      console.error(err);
      return sendError(res, 500, "internal error");
    }
    const message = typeof e.message === "string" ? e.message : "request failed";
    sendError(res, status, status === 400 ? `bad request: ${message}` : message);
  });

  return app;
}
