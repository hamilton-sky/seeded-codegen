import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { appointmentsRouter } from "./appointments.ts";
import { HttpError } from "./http.ts";
import { patientsRouter } from "./patients.ts";
import { practitionersRouter } from "./practitioners.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/practitioners", practitionersRouter(db));
  app.use("/patients", patientsRouter(db));
  app.use("/appointments", appointmentsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "the body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
