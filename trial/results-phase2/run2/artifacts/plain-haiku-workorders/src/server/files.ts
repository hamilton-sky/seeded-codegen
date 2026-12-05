import { Router } from "express";
import type { Request as ExpressRequest } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { files } from "../db/files.ts";
import { HttpError, requireUser } from "./http.ts";

const MAX_BYTES = 10 * 1024 * 1024;
const FIELD_HINT = "Send the photo as multipart form data in a field named file";

async function readRaw(req: ExpressRequest): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BYTES) throw new HttpError(400, "The photo is too large (10 MB at most)");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

async function readUpload(req: ExpressRequest): Promise<File> {
  const raw = await readRaw(req);
  let form: FormData;
  try {
    form = await new Request("http://localhost/files", {
      method: "POST",
      headers: { "content-type": req.headers["content-type"] ?? "" },
      body: new Uint8Array(raw),
    }).formData();
  } catch {
    throw new HttpError(400, FIELD_HINT);
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, FIELD_HINT);
  return file;
}

export function filesRouter(db: Db): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    requireUser(req);
    const file = await readUpload(req);
    if (!file.type.startsWith("image/")) throw new HttpError(400, "The photo must be an image");
    const id = randomUUID();
    await db.insert(files).values({
      id,
      contentType: file.type,
      size: file.size,
      data: Buffer.from(await file.arrayBuffer()).toString("base64"),
      createdAt: new Date().toISOString(),
    });
    res.status(201).json({ id, contentType: file.type, size: file.size });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, "File not found");
    res.type(row.contentType).send(Buffer.from(row.data, "base64"));
  });

  return router;
}
