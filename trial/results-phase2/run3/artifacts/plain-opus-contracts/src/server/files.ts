import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files, type FileRow } from "../db/schema.ts";
import { badRequest, notFound } from "./errors.ts";

const MAX_BYTES = 25 * 1024 * 1024;

/** A PDF starts with `%PDF`; an upload sent as application/pdf is also taken at its word. */
export function isPdf(file: Pick<FileRow, "data" | "mimeType">): boolean {
  const head = Buffer.from(file.data.slice(0, 16), "base64").subarray(0, 5).toString("latin1");
  return head.startsWith("%PDF") || file.mimeType.toLowerCase() === "application/pdf";
}

export function filesRouter(db: Db): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
      throw badRequest("Send the file as multipart/form-data under `file`", { file: "A file is required" });
    }
    const headers = new Headers();
    headers.set("content-type", contentType);
    let form: FormData;
    try {
      const request = new Request("http://localhost/files", {
        method: "POST",
        headers,
        body: Readable.toWeb(req) as ReadableStream,
        duplex: "half",
      } as RequestInit);
      form = await request.formData();
    } catch {
      throw badRequest("The upload could not be read", { file: "The upload could not be read" });
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw badRequest("A file is required under `file`", { file: "A file is required" });
    if (file.size > MAX_BYTES) throw badRequest("The file is too large", { file: "The file must be at most 25 MB" });
    const bytes = Buffer.from(await file.arrayBuffer());
    const [row] = await db
      .insert(files)
      .values({
        id: randomUUID(),
        filename: file.name || "upload",
        mimeType: file.type || "application/octet-stream",
        size: bytes.length,
        data: bytes.toString("base64"),
      })
      .returning();
    res.status(201).json({ id: row!.id, filename: row!.filename, mimeType: row!.mimeType, size: row!.size });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw notFound(`File ${req.params.id} not found`);
    res.setHeader("content-type", row.mimeType);
    res.setHeader("content-disposition", `inline; filename="${row.filename.replace(/["\\\r\n]/g, "_")}"`);
    res.send(Buffer.from(row.data, "base64"));
  });

  return router;
}
