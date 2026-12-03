import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.ts";
import { assessmentsRouter } from "./assessments.ts";
import { claimItemsRouter } from "./claim-items.ts";
import { claimsRouter } from "./claims.ts";
import { HttpError } from "./http.ts";
import { createPaymentsNotifier } from "./payments.ts";
import type { PaymentsNotifier } from "./payments.ts";
import { policiesRouter } from "./policies.ts";
import { uiRouter } from "./ui.ts";

export type AppOptions = {
  notifyPayments?: PaymentsNotifier;
  distDir?: string;
};

export function createApp(db: Db, options: AppOptions = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  const notifyPayments = options.notifyPayments ?? createPaymentsNotifier(db, process.env.PAYMENTS_WEBHOOK_URL);

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/policies", policiesRouter(db));
  app.use("/claims", claimsRouter(db, notifyPayments));
  app.use("/claim-items", claimItemsRouter(db));
  app.use("/assessments", assessmentsRouter(db));
  app.use("/ui", uiRouter(options.distDir));

  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { status?: unknown; statusCode?: unknown; type?: unknown; message?: unknown };
    const status = typeof e?.status === "number" ? e.status : typeof e?.statusCode === "number" ? e.statusCode : 500;
    if (status >= 400 && status < 500) {
      const message =
        e.type === "entity.parse.failed" ? "The request body is not valid JSON" : String(e.message ?? "Bad request");
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side" });
  });

  return app;
}
