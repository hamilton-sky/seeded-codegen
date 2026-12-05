import express from "express";
import type { Db } from "../db/client.ts";
import { appointmentsRouter } from "./appointments.ts";
import { createContext } from "./context.ts";
import { errorHandler, notFound } from "./http.ts";
import { patientsRouter } from "./patients.ts";
import { practitionersRouter } from "./practitioners.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const ctx = createContext(db);
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/practitioners", practitionersRouter(ctx));
  app.use("/patients", patientsRouter(ctx));
  app.use("/appointments", appointmentsRouter(ctx));
  app.use("/ui", uiRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
