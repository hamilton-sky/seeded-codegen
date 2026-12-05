import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { errorHandler, serialiseWrites } from "./http.ts";
import { laptopsRouter } from "./laptops.ts";
import { licenceSeatsRouter } from "./licence-seats.ts";
import { licencesRouter } from "./licences.ts";
import { peopleRouter } from "./people.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use(serialiseWrites());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/people", peopleRouter(db));
  app.use("/laptops", laptopsRouter(db));
  app.use("/licences", licencesRouter(db));
  app.use("/licence-seats", licenceSeatsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
