import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import express from "express";
import type { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/files.ts";
import { contentTypeOf } from "../shared/files.ts";
import type { Upload } from "../shared/files.ts";
import { HttpError } from "./http.ts";

const MAX_BYTES = 10 * 1024 * 1024;

type ResponseBody = ConstructorParameters<typeof Response>[0];

export function filesRouter(db: Db): Router {
  const router = express.Router();

  router.post("/", async (req, res) => {
    const type = req.headers["content-type"] ?? "";
    if (!type.toLowerCase().startsWith("multipart/form-data")) {
      throw new HttpError(400, "Send the file as multipart/form-data, under the field 'file'");
    }
    const length = Number(req.headers["content-length"] ?? 0);
    if (length > MAX_BYTES + 64 * 1024) throw new HttpError(400, "The file is larger than 10 MB");
    let form: FormData;
    try {
      const body = Readable.toWeb(req) as unknown as ResponseBody;
      form = await new Response(body, { headers: { "content-type": type } }).formData();
    } catch {
      throw new HttpError(400, "The upload could not be read as multipart/form-data");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw new HttpError(400, "file: no file was sent under 'file'");
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new HttpError(400, "The file is larger than 10 MB");
    const name = file.name || "upload";
    const upload: Upload = {
      id: randomUUID(),
      name,
      size: bytes.length,
      contentType: contentTypeOf(file.type, name),
    };
    await db.insert(files).values({ ...upload, data: bytes.toString("base64") });
    res.status(201).json(upload);
  });

  router.get("/:id/info", async (req, res) => {
    const [row] = await db
      .select({ id: files.id, name: files.name, size: files.size, contentType: files.contentType })
      .from(files)
      .where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, `No upload with id ${req.params.id}`);
    res.json(row);
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, `No upload with id ${req.params.id}`);
    res.setHeader("Content-Type", row.contentType);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`);
    res.status(200).send(Buffer.from(row.data, "base64"));
  });

  return router;
}
