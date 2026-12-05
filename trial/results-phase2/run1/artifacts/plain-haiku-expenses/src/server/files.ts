import { randomUUID } from "node:crypto";
import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { requireCaller } from "./auth.ts";
import { HttpError } from "./http.ts";
import { findFile } from "./records.ts";

const SEND_AS_FORM = "Send the receipt as multipart form data under the field file";

export function filesRouter(db: Db): Router {
  const router = Router();

  router.post(
    "/",
    express.raw({ type: "multipart/form-data", limit: "12mb" }),
    async (req, res) => {
      requireCaller(req);
      const body = req.body;
      if (!Buffer.isBuffer(body)) throw new HttpError(400, SEND_AS_FORM);
      let form: FormData;
      try {
        const request = new Request("http://localhost/files", {
          method: "POST",
          headers: { "content-type": req.get("content-type") ?? "" },
          body,
        });
        form = await request.formData();
      } catch {
        throw new HttpError(400, SEND_AS_FORM);
      }
      const file = form.get("file");
      if (!(file instanceof File)) throw new HttpError(400, "Send the receipt under the field file");
      if (!(file.type.startsWith("image/") || file.type === "application/pdf")) {
        throw new HttpError(400, "A receipt must be an image or a PDF");
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const row = {
        id: randomUUID(),
        name: file.name || "receipt",
        size: bytes.length,
        contentType: file.type,
        data: bytes.toString("base64"),
      };
      await db.insert(files).values(row);
      res.status(201).json({ id: row.id, name: row.name, size: row.size, contentType: row.contentType });
    },
  );

  router.get("/:id", async (req, res) => {
    const row = await findFile(db, req.params.id);
    res.set("Content-Type", row.contentType);
    res.send(Buffer.from(row.data, "base64"));
  });

  return router;
}
