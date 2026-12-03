import express, { type ErrorRequestHandler } from "express";
import type { AppContext } from "./context.ts";
import { HttpError } from "./http.ts";
import { openingsRouter } from "./openings.ts";
import { candidatesRouter } from "./candidates.ts";
import { applicationsRouter } from "./applications.ts";
import { interviewsRouter } from "./interviews.ts";
import { uiRouter } from "./ui.ts";

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  // Body-parser errors (malformed JSON) carry their own 4xx status.
  const status = typeof error?.status === "number" ? error.status : 500;
  if (status >= 500) {
    console.error(error);
    res.status(500).json({ error: "Something went wrong" });
    return;
  }
  res.status(status).json({ error: String(error.message) });
};

export function createApp(ctx: AppContext) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/openings", openingsRouter(ctx));
  app.use("/candidates", candidatesRouter(ctx));
  app.use("/applications", applicationsRouter(ctx));
  app.use("/interviews", interviewsRouter(ctx));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);

  return app;
}
