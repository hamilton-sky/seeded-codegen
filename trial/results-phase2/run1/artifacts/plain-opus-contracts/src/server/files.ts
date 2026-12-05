import { Router } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { HttpError, notFound } from "./errors.ts";

const MAX_BYTES = 25 * 1024 * 1024;

export function filesRouter(db: Db): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
      throw new HttpError(400, "Send the file as multipart/form-data under 'file'", { file: "A file is required" });
    }
    const length = Number(req.headers["content-length"] ?? 0);
    if (length > MAX_BYTES) throw new HttpError(400, "The file is too large", { file: "The file is too large" });
    let form: FormData;
    try {
      const request = new Request("http://localhost/files", {
        method: "POST",
        headers: { "content-type": contentType },
        body: Readable.toWeb(req) as ReadableStream,
        duplex: "half",
      } as RequestInit & { duplex: "half" });
      form = await request.formData();
    } catch {
      throw new HttpError(400, "The upload could not be read", { file: "The upload could not be read" });
    }
    const file = form.get("file");
    if (!file || typeof file === "string") {
      throw new HttpError(400, "file: A file is required", { file: "A file is required" });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new HttpError(400, "The file is too large", { file: "The file is too large" });
    const mimeType = file.type || "application/octet-stream";
    const isPdf = bytes.subarray(0, 5).toString("latin1") === "%PDF-" || mimeType === "application/pdf";
    const id = randomUUID();
    const filename = file.name || "upload";
    await db.insert(files).values({ id, filename, mimeType, size: bytes.length, isPdf, data: bytes.toString("base64") });
    res.status(201).json({ id, filename, mimeType, size: bytes.length, isPdf });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw notFound("File");
    res.setHeader("Content-Type", row.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${row.filename.replace(/["\\\r\n]/g, "_")}"`);
    res.send(Buffer.from(row.data, "base64"));
  });

  return router;
}
