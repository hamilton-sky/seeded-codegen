import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { applicationsRouter } from "./applications.ts";
import { candidatesRouter } from "./candidates.ts";
import { errorHandler, notFound } from "./http.ts";
import { interviewsRouter } from "./interviews.ts";
import { openingsRouter } from "./openings.ts";
import { uiRouter } from "./static.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/openings", openingsRouter(db));
  app.use("/candidates", candidatesRouter(db));
  app.use("/applications", applicationsRouter(db));
  app.use("/interviews", interviewsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, _res, next) => next(notFound(`No route for ${req.method} ${req.path}`)));
  app.use(errorHandler);
  return app;
}
