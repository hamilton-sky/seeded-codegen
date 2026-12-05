import express from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { files } from "../db/schema.ts";
import { uploadSchema } from "../shared/files.ts";
import type { UploadedFile } from "../shared/files.ts";
import { HttpError, parseBody, requireCaller } from "./http.ts";

const byExtension: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

/** The declared type, or a guess from the bytes and the name when the browser sent none. */
function contentTypeOf(declared: string, name: string, bytes: Uint8Array): string {
  const t = declared.split(";")[0]!.trim().toLowerCase();
  if (t && t !== "application/octet-stream") return t;
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8) return "image/jpeg";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return byExtension[ext] ?? (t || "application/octet-stream");
}

export function filesRouter(db: Db) {
  const router = express.Router();

  router.post("/", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    const who = requireCaller(req);
    const type = req.header("content-type") ?? "";
    const body: unknown = req.body;
    if (!type.toLowerCase().startsWith("multipart/form-data") || !Buffer.isBuffer(body)) {
      throw new HttpError(400, "Send a multipart form with the file under 'file'");
    }
    let form: FormData;
    try {
      const init: RequestInit = { method: "POST", headers: { "content-type": type }, body: new Uint8Array(body) as any };
      form = await new Request("http://upload.local/", init).formData();
    } catch {
      throw new HttpError(400, "The multipart form could not be read");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw new HttpError(400, "file: no file was sent under 'file'");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const meta = parseBody(uploadSchema, {
      name: file.name || "receipt",
      size: bytes.byteLength,
      contentType: contentTypeOf(file.type, file.name || "", bytes),
    });
    const id = randomUUID();
    await db.insert(files).values({
      id,
      name: meta.name,
      size: meta.size,
      contentType: meta.contentType,
      data: Buffer.from(bytes).toString("base64"),
      uploadedBy: who.id,
    });
    const out: UploadedFile = { id, name: meta.name, size: meta.size, contentType: meta.contentType };
    res.status(201).json(out);
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, `No upload with id ${req.params.id}`);
    const data = Buffer.from(row.data, "base64");
    res.setHeader("Content-Type", row.contentType);
    res.setHeader("Content-Length", String(data.byteLength));
    res.setHeader("Content-Disposition", `inline; filename="${row.name.replace(/["\\\r\n]/g, "_")}"`);
    res.status(200).end(data);
  });

  return router;
}
