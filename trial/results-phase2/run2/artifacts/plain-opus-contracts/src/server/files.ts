import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { HttpError, notFound } from "./errors.ts";

const MAX_BYTES = 20 * 1024 * 1024;

async function readForm(req: Request): Promise<FormData> {
  const type = req.headers["content-type"] ?? "";
  if (!type.startsWith("multipart/form-data")) {
    throw new HttpError(400, "Send the file as multipart/form-data under `file`", { file: "A file is required" });
  }
  const request = new globalThis.Request("http://local/upload", {
    method: "POST",
    headers: { "content-type": type },
    body: Readable.toWeb(req) as ReadableStream,
    duplex: "half",
  } as RequestInit);
  try {
    return await request.formData();
  } catch {
    throw new HttpError(400, "The upload could not be read", { file: "The upload could not be read" });
  }
}

export function filesRouter(db: Db) {
  const router = Router();

  router.post("/", async (req, res) => {
    const form = await readForm(req);
    const file = form.get("file");
    if (!file || typeof file === "string") {
      throw new HttpError(400, "Invalid input: file: A file is required", { file: "A file is required" });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_BYTES) {
      throw new HttpError(400, "Invalid input: file: The file must be at most 20 MB", { file: "The file must be at most 20 MB" });
    }
    const filename = file.name || "upload";
    const mimeType = file.type || "application/octet-stream";
    const isPdf = bytes.subarray(0, 5).toString("latin1") === "%PDF-" || mimeType === "application/pdf";
    const id = randomUUID();
    await db.insert(files).values({
      id,
      filename,
      mimeType,
      size: bytes.length,
      isPdf: isPdf ? 1 : 0,
      dataBase64: bytes.toString("base64"),
    });
    res.status(201).json({ id, filename, mimeType, size: bytes.length, isPdf });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw notFound("File");
    res.setHeader("Content-Type", row.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${row.filename.replace(/["\\\r\n]/g, "_")}"`);
    res.send(Buffer.from(row.dataBase64, "base64"));
  });

  return router;
}
