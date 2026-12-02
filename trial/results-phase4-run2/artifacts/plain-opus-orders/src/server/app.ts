import express from "express";
import type { Db } from "../db/client.ts";
import { errorHandler, notFound } from "./http.ts";
import { orderLinesRouter } from "./order-lines.ts";
import { ordersRouter } from "./orders.ts";
import { productsRouter } from "./products.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/products", productsRouter(db));
  app.use("/orders", ordersRouter(db));
  app.use("/order-lines", orderLinesRouter(db));
  app.use("/ui", uiRouter());

  app.use(() => {
    throw notFound("Route");
  });
  app.use(errorHandler);
  return app;
}
