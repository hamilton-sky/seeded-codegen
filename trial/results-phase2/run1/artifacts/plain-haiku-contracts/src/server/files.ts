import { randomUUID } from "node:crypto";
import express from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { HttpError } from "./errors.ts";

const MAX_UPLOAD = "25mb";

function isPdf(bytes: Buffer): boolean {
  return bytes.subarray(0, 5).toString("latin1") === "%PDF-";
}

export function filesRouter(db: Db) {
  const router = express.Router();

  // The upload arrives as multipart/form-data. It is read as raw bytes, then parsed with
  // the platform's Request.formData(), so no extra multipart package is needed.
  router.post("/", express.raw({ type: "multipart/form-data", limit: MAX_UPLOAD }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(400, "Send the PDF as multipart form data under the field \"file\"");
    }
    let form: FormData;
    try {
      const request = new Request("http://localhost/files", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"] ?? "" },
        body: req.body,
      });
      form = await request.formData();
    } catch {
      throw new HttpError(400, "Send the PDF as multipart form data under the field \"file\"");
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new HttpError(400, "Send the PDF as multipart form data under the field \"file\"", {
        file: "A file is required",
      });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length === 0) throw new HttpError(400, "The file is empty", { file: "The file is empty" });
    if (!isPdf(bytes)) throw new HttpError(400, "The document must be a PDF", { file: "Must be a PDF" });

    const id = randomUUID();
    const name = file.name || "document.pdf";
    await db.insert(files).values({
      id,
      name,
      contentType: "application/pdf",
      size: bytes.length,
      data: bytes,
    });
    res.status(201).json({ id, name, contentType: "application/pdf", size: bytes.length });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id)).limit(1);
    if (!row) throw new HttpError(404, "File not found");
    res.status(200);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${row.name.replace(/"/g, "")}"`);
    res.send(row.data);
  });

  return router;
}
