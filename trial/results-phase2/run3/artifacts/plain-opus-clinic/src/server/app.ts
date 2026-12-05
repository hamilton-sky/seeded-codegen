import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { appointmentsRouter } from "./appointments.ts";
import { HttpError } from "./http.ts";
import { patientsRouter } from "./patients.ts";
import { practitionersRouter } from "./practitioners.ts";
import { uiRouter } from "./ui.ts";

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
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status = e?.status ?? e?.statusCode;
    if (e?.type === "entity.parse.failed") {
      res.status(400).json({ error: "The body is not valid JSON" });
      return;
    }
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: e.message || "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
