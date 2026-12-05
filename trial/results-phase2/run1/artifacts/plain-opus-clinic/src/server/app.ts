import express from "express";
import type { Express } from "express";
import type { Db } from "../db/client.ts";
import { appointmentsRouter } from "./appointments.ts";
import { errorHandler } from "./http.ts";
import { patientsRouter } from "./patients.ts";
import { practitionersRouter } from "./practitioners.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect(302, "/ui/");
  });

  app.use("/practitioners", practitionersRouter(db));
  app.use("/patients", patientsRouter(db));
  app.use("/appointments", appointmentsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
