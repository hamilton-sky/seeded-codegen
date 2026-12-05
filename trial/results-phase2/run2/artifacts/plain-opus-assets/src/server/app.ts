import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { laptopsRouter } from "./laptops.ts";
import { licenceSeatsRouter } from "./licenceSeats.ts";
import { licencesRouter } from "./licences.ts";
import { peopleRouter } from "./people.ts";
import { uiRouter } from "./static.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/people", peopleRouter(db));
  app.use("/laptops", laptopsRouter(db));
  app.use("/licences", licencesRouter(db));
  app.use("/licence-seats", licenceSeatsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e && e.type === "entity.parse.failed") {
      res.status(400).json({ error: "The request body is not valid JSON" });
      return;
    }
    if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
