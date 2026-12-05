import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { shiftsRouter } from "./shifts.ts";
import { signupsRouter } from "./signups.ts";
import { uiRouter } from "./ui.ts";
import { volunteersRouter } from "./volunteers.ts";

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/volunteers", volunteersRouter(db));
  app.use("/shifts", shiftsRouter(db));
  app.use("/signups", signupsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = typeof err?.status === "number" ? err.status : 500;
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: status === 400 ? "The body must be valid JSON" : String(err.message) });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  };
  app.use(onError);
  return app;
}
