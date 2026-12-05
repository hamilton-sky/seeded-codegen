import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { isAllowedReceiptType, type Upload } from "../shared/expenses.ts";
import { badRequest, caller, h, notFound } from "./http.ts";

const EXT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  svg: "image/svg+xml",
};

export function filesRouter(db: Db) {
  const r = Router();

  r.post(
    "/",
    express.raw({ type: () => true, limit: "15mb" }),
    h(async (req, res) => {
      const ct = req.header("content-type") ?? "";
      if (!ct.toLowerCase().startsWith("multipart/form-data")) {
        throw badRequest("Send the receipt as a multipart form with the file under 'file'");
      }
      let form: FormData;
      try {
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        form = await new Response(new Uint8Array(buf), { headers: { "content-type": ct } }).formData();
      } catch {
        throw badRequest("The multipart form could not be read");
      }
      const file = form.get("file");
      if (!file || typeof file === "string") throw badRequest("file: a file is required under 'file'");
      const name = file.name || "receipt";
      let type = (file.type || "").split(";")[0].trim().toLowerCase();
      if (!type || type === "application/octet-stream") {
        type = EXT_TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? type;
      }
      if (!type || !isAllowedReceiptType(type)) {
        throw badRequest("file: a receipt must be an image or a PDF");
      }
      const data = Buffer.from(await file.arrayBuffer());
      const row: Upload = { id: randomUUID(), name, size: data.length, contentType: type };
      await db.insert(files).values({ ...row, data: data.toString("base64"), uploadedBy: caller(req)?.userId ?? null });
      res.status(201).json(row);
    }),
  );

  r.get(
    "/:id",
    h(async (req, res) => {
      const [row] = await db.select().from(files).where(eq(files.id, String(req.params.id)));
      if (!row) throw notFound(`No upload with id ${req.params.id}`);
      res.setHeader("Content-Type", row.contentType);
      res.setHeader("Content-Disposition", `inline; filename="${row.name.replace(/["\\\r\n]/g, "_")}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (row.contentType === "image/svg+xml") res.setHeader("Content-Security-Policy", "script-src 'none'");
      res.status(200).send(Buffer.from(row.data, "base64"));
    }),
  );

  return r;
}
