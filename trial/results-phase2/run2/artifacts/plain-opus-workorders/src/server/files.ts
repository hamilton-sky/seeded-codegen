import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { badRequest, notFound, requireCaller } from "./http.ts";

const MAX_BYTES = 10 * 1024 * 1024;

function sniffImage(b: Uint8Array): string | null {
  const starts = (sig: number[], off = 0) => sig.every((v, i) => b[off + i] === v);
  if (starts([0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (starts([0x42, 0x4d])) return "image/bmp";
  return null;
}

async function readForm(req: Request): Promise<FormData> {
  const type = req.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) {
    throw badRequest("Send the file as multipart/form-data under the field \"file\"");
  }
  const request = new globalThis.Request("http://local/upload", {
    method: "POST",
    headers: { "content-type": type },
    body: Readable.toWeb(req) as unknown as ReadableStream,
    duplex: "half",
  } as RequestInit);
  try {
    return await request.formData();
  } catch {
    throw badRequest("The multipart form could not be read");
  }
}

export function filesRouter(db: Db) {
  const r = Router();

  r.post("/", async (req, res) => {
    requireCaller(req);
    const form = await readForm(req);
    const file = form.get("file");
    if (!file || typeof file === "string") throw badRequest("file is required");
    const data = new Uint8Array(await file.arrayBuffer());
    if (data.byteLength === 0) throw badRequest("file is empty");
    if (data.byteLength > MAX_BYTES) throw badRequest("file is larger than 10 MB");
    let mime = (file.type || "").toLowerCase().split(";")[0]!.trim();
    const sniffed = sniffImage(data);
    if (!mime || mime === "application/octet-stream") mime = sniffed ?? mime;
    if (!mime.startsWith("image/")) throw badRequest("The photo must be an image");
    const id = randomUUID();
    const createdAt = new Date();
    const filename = (file as File).name || "upload";
    await db.insert(files).values({ id, filename, mimeType: mime, data, createdAt });
    res.status(201).json({ id, filename, mimeType: mime, size: data.byteLength, createdAt: createdAt.toISOString() });
  });

  r.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw notFound(`File ${req.params.id} not found`);
    res.setHeader("content-type", row.mimeType);
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    res.send(Buffer.from(row.data));
  });

  return r;
}
