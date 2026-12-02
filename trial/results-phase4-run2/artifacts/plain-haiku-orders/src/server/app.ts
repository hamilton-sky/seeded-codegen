import express, { type NextFunction, type Request, type Response } from "express";
import { type Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { ordersRouter } from "./orders.ts";
import { orderLinesRouter } from "./order-lines.ts";
import { productsRouter } from "./products.ts";
import { serveUi } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/products", productsRouter(db));
  app.use("/orders", ordersRouter(db));
  app.use("/order-lines", orderLinesRouter(db));

  serveUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { status?: unknown; message?: unknown };
    if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      const message = e.status === 400 ? `bad request: ${String(e.message)}` : String(e.message);
      res.status(e.status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
