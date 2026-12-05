import { Router } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { badRequest, notFound } from "./http.ts";

const MAX_BYTES = 10 * 1024 * 1024;

function sniffImage(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a")) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 2 && b.subarray(0, 2).toString("latin1") === "BM") return "image/bmp";
  return null;
}

export function filesRouter(db: Db): Router {
  const r = Router();

  r.post("/", async (req, res) => {
    const type = req.header("content-type") ?? "";
    if (!type.toLowerCase().startsWith("multipart/form-data")) throw badRequest("Send the file as multipart/form-data under 'file'");
    let form: FormData;
    try {
      const request = new Request("http://local/upload", {
        method: "POST",
        headers: { "content-type": type },
        body: Readable.toWeb(req) as ReadableStream,
        duplex: "half",
      } as RequestInit);
      form = await request.formData();
    } catch {
      throw badRequest("The upload could not be read as a multipart form");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw badRequest("The file is missing: send it under 'file'");
    const data = Buffer.from(await file.arrayBuffer());
    if (data.length === 0) throw badRequest("The file is empty");
    if (data.length > MAX_BYTES) throw badRequest("The file is larger than 10 MB");
    const declared = (file.type || "").toLowerCase().split(";")[0].trim();
    const sniffed = sniffImage(data);
    let mimeType: string;
    if (declared.startsWith("image/")) mimeType = declared;
    else if ((declared === "" || declared === "application/octet-stream") && sniffed) mimeType = sniffed;
    else throw badRequest("The file must be an image");
    const id = randomUUID();
    const filename = file.name || "upload";
    await db.insert(files).values({ id, filename, mimeType, size: data.length, data });
    res.status(201).json({ id, filename, mimeType, size: data.length, url: `/files/${id}` });
  });

  r.get("/:id", async (req, res) => {
    const [f] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!f) throw notFound(`File ${req.params.id} not found`);
    res.setHeader("content-type", f.mimeType);
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    res.setHeader("x-content-type-options", "nosniff");
    if (f.mimeType === "image/svg+xml") res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'");
    res.send(f.data);
  });

  return r;
}
