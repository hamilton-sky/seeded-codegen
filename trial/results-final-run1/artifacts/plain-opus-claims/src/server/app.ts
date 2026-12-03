import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { policiesRouter } from "./policies.ts";
import { claimsRouter } from "./claims.ts";
import { claimItemsRouter } from "./claim-items.ts";
import { assessmentsRouter } from "./assessments.ts";
import { uiRouter } from "./static.ts";
import { createPaymentsNotifier, type PaymentsNotifier } from "./payments.ts";

export function createApp(db: Db, options: { notifyPayments?: PaymentsNotifier } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/policies", policiesRouter(db));
  app.use("/claims", claimsRouter(db, options.notifyPayments ?? createPaymentsNotifier()));
  app.use("/claim-items", claimItemsRouter(db));
  app.use("/assessments", assessmentsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e?.type === "entity.parse.failed") {
      res.status(400).json({ error: "The body is not valid JSON" });
      return;
    }
    if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  };
  app.use(onError);
  return app;
}
