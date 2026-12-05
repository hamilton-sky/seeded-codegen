import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { appointmentsRouter } from "./appointments.ts";
import { HttpError } from "./http.ts";
import { patientsRouter } from "./patients.ts";
import { practitionersRouter } from "./practitioners.ts";
import { uiRouter } from "./static.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/practitioners", practitionersRouter(db));
  app.use("/patients", patientsRouter(db));
  app.use("/appointments", appointmentsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) console.error(err);
    const message =
      err?.type === "entity.parse.failed"
        ? "The body is not valid JSON"
        : status >= 500
          ? "Something went wrong"
          : String(err?.message ?? "Bad request");
    res.status(status).json({ error: message });
  };
  app.use(onError);
  return app;
}
