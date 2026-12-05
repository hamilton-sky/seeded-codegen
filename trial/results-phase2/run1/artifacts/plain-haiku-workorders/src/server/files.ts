import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import express from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/schema.ts";
import { HttpError, requireCaller } from "./http.ts";

export function filesRouter(db: Db) {
  const router = express.Router();

  router.post("/", async (req, res) => {
    requireCaller(req);
    const contentType = req.headers["content-type"];
    if (!contentType?.startsWith("multipart/form-data")) {
      throw new HttpError(400, "Send a multipart form with the file under 'file'");
    }
    // Parse the multipart body with the Web Request API that Node 22 provides.
    const parsed = new Request("http://localhost/files", {
      method: "POST",
      headers: { "content-type": contentType },
      body: Readable.toWeb(req) as ReadableStream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    let form: FormData;
    try {
      form = await parsed.formData();
    } catch {
      throw new HttpError(400, "The upload could not be read as a multipart form");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "A file is required under 'file'");
    if (!file.type.startsWith("image/")) throw new HttpError(400, "The file must be an image");

    const id = randomUUID();
    await db.insert(files).values({
      id,
      name: file.name || "upload",
      contentType: file.type,
      size: file.size,
      data: new Uint8Array(await file.arrayBuffer()),
      createdAt: new Date(),
    });
    res.status(201).json({ id, name: file.name, contentType: file.type, size: file.size });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, "Unknown file");
    res.type(row.contentType).send(Buffer.from(row.data));
  });

  return router;
}
