import { randomUUID } from "node:crypto";
import express from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { files } from "../db/files.ts";
import { HttpError, requireCaller } from "./http.ts";

export type Part = {
  name: string;
  filename: string | null;
  contentType: string | null;
  data: Buffer;
};

/** A small multipart/form-data parser: enough for one or a few uploaded files. */
export function parseMultipart(buf: Buffer, boundary: string): Part[] {
  const delim = Buffer.from(`--${boundary}`);
  const parts: Part[] = [];
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    let start = pos + delim.length;
    if (buf[start] === 45 && buf[start + 1] === 45) break; // closing "--"
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    let end = next;
    if (buf[end - 2] === 13 && buf[end - 1] === 10) end -= 2;
    const part = buf.subarray(start, end);
    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd !== -1) {
      const headers: Record<string, string> = {};
      for (const line of part.subarray(0, headerEnd).toString("utf8").split("\r\n")) {
        const i = line.indexOf(":");
        if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
      const disposition = headers["content-disposition"] ?? "";
      parts.push({
        name: /\bname="([^"]*)"/i.exec(disposition)?.[1] ?? "",
        filename: /\bfilename="([^"]*)"/i.exec(disposition)?.[1] ?? null,
        contentType: headers["content-type"] ?? null,
        data: Buffer.from(part.subarray(headerEnd + 4)),
      });
    }
    pos = next;
  }
  return parts;
}

function sniffImage(data: Buffer): string | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  const head = data.subarray(0, 12).toString("latin1");
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

const EXT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  bmp: "image/bmp",
};

export function filesRouter(db: Db) {
  const router = express.Router();

  router.post("/", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    const caller = requireCaller(req);
    const ct = req.get("content-type") ?? "";
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
    if (!/^multipart\/form-data/i.test(ct) || !m) {
      throw new HttpError(400, "Send the file as multipart/form-data under the field file");
    }
    const boundary = (m[1] ?? m[2] ?? "").trim();
    const raw: unknown = req.body;
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.alloc(0);
    const part = parseMultipart(buf, boundary).find((p) => p.name === "file" && p.filename !== null);
    if (!part) throw new HttpError(400, "No file was sent under the field file");

    const filename = part.filename || "upload";
    const declared = (part.contentType ?? "").split(";")[0]!.trim().toLowerCase();
    const ext = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
    let mimeType = declared || "application/octet-stream";
    if (mimeType === "application/octet-stream") {
      mimeType = sniffImage(part.data) ?? EXT_TYPES[ext] ?? mimeType;
    }
    const isImage = mimeType.startsWith("image/");
    const id = randomUUID();
    const createdAt = new Date();
    await db.insert(files).values({
      id,
      filename,
      mimeType,
      size: part.data.length,
      isImage,
      data: part.data.toString("base64"),
      uploadedBy: caller.id,
      createdAt,
    });
    res.status(201).json({
      id,
      filename,
      contentType: mimeType,
      size: part.data.length,
      isImage,
      createdAt: createdAt.toISOString(),
    });
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, `File ${req.params.id} not found`);
    res.setHeader("content-type", row.mimeType);
    res.setHeader("cache-control", "public, max-age=3600");
    res.setHeader("x-content-type-options", "nosniff");
    res.send(Buffer.from(row.data, "base64"));
  });

  return router;
}
