// Uploaded files: POST /files (multipart, the file under `file`), GET /files/:id (the bytes, with their type and a
// Content-Disposition) and GET /files/:id/info (the metadata). Copied as is into a generated app (src/server/files.ts)
// only when the spec has a `file` or `image` field.
//
// A field holds the id of an upload. The id is a random UUID, so the bytes need no permission of their own: whoever has
// the id may read the file (the same bargain as an unlisted link). Uploads are checked twice: here, against what any
// field of the app takes (type from the bytes, never from the name; the largest size), and when a row names one, against
// that field's own `accept` and `maxBytes` (checkFiles).
//
// Storage is a FileStore. DiskStore (the default) keeps `<id>` (the bytes) and `<id>.json` (the metadata) under
// FILES_DIR; unset, beside the database (`<PGLITE_DATA_DIR>-files`), or in a temporary folder for an in-memory one.
// A store for S3 or another bucket implements the same five methods; `describe` is synchronous because the checks that
// use it run inside the request's validation, so such a store answers it from a local index.
//
// Orphans: an upload no row names stays in the store, and deleting a row never deletes its file (another row may name
// it). `FileStore.list()` and `remove()` let an operator sweep the ones older than a day that nothing refers to.
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import express from "express";
import { HttpError } from "./http.ts";

export type FileMeta = {
  id: string;
  name: string;
  size: number;
  contentType: string;
  createdAt: string;
  /** With workspaces: the workspace the upload was made in; only its members may read it or name it in a row. */
  workspaceId?: string;
};

/** Where uploads live. The seam for S3: implement these and pass the store to `useFileStore`. */
export interface FileStore {
  put(meta: FileMeta, bytes: Buffer): Promise<void>;
  /** The metadata of an upload, or null when there is none (or the id is not one). Synchronous: see the file's comment. */
  describe(id: string): FileMeta | null;
  /** The bytes as a stream, or null when there are none. */
  open(id: string): NodeJS.ReadableStream | null;
  list(): FileMeta[];
  remove(id: string): Promise<void>;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Files on local disk: `<dir>/<id>` and `<dir>/<id>.json`, written to a temporary name and renamed, so a half-written upload is never read. */
export class DiskStore implements FileStore {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }
  async put(meta: FileMeta, bytes: Buffer): Promise<void> {
    const base = join(this.dir, meta.id);
    writeFileSync(`${base}.part`, bytes);
    renameSync(`${base}.part`, base);
    writeFileSync(`${base}.json.part`, JSON.stringify(meta));
    renameSync(`${base}.json.part`, `${base}.json`);
  }
  describe(id: string): FileMeta | null {
    if (!ID.test(id)) return null;
    try {
      return JSON.parse(readFileSync(join(this.dir, `${id}.json`), "utf8")) as FileMeta;
    } catch {
      return null;
    }
  }
  open(id: string): NodeJS.ReadableStream | null {
    if (!ID.test(id) || !existsSync(join(this.dir, id))) return null;
    return createReadStream(join(this.dir, id));
  }
  list(): FileMeta[] {
    return readdirSync(this.dir)
      .filter((n) => n.endsWith(".json") && ID.test(n.slice(0, -5)))
      .flatMap((n) => this.describe(n.slice(0, -5)) ?? []);
  }
  async remove(id: string): Promise<void> {
    if (!ID.test(id)) return;
    rmSync(join(this.dir, id), { force: true });
    rmSync(join(this.dir, `${id}.json`), { force: true });
  }
}

let current: FileStore | undefined;

/** Uses `store` for every upload and download from now on (a test, or a store for another backend). */
export function useFileStore(store: FileStore): void {
  current = store;
}

/** The store: the one `useFileStore` set, else a DiskStore in FILES_DIR (see the file's comment for the default). */
export function fileStore(): FileStore {
  if (current) return current;
  const configured = process.env.FILES_DIR;
  const data = process.env.PGLITE_DATA_DIR;
  current = new DiskStore(configured ? configured : data ? `${data.replace(/[\\/]+$/, "")}-files` : mkdtempSync(join(tmpdir(), "app-files-")));
  return current;
}

// ---- what a file is: its type from its bytes ----

/** The types whose bytes can be told: png, jpeg, gif, webp and pdf. */
export function sniff(bytes: Buffer): string | null {
  const at = (offset: number, text: string): boolean => bytes.subarray(offset, offset + text.length).toString("latin1") === text;
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(0, "%PDF-")) return "application/pdf";
  return null;
}

/** The kinds of file whose content type is trusted for what it says: plain text and CSV, when the bytes are text. */
const TEXT_TYPES = ["text/plain", "text/csv"];

/** The type of an upload: what its bytes say, else the type it was sent as when that is text (and the bytes are) or something this app takes by name. Null when the bytes contradict the type. */
function typeOf(bytes: Buffer, sent: string, takes: (type: string) => boolean): string | null {
  const found = sniff(bytes);
  if (found) return found;
  const declared = sent.split(";")[0]!.trim().toLowerCase();
  if (declared === "" || declared === "application/octet-stream") return "application/octet-stream";
  // A picture or a PDF that the bytes do not show is not one.
  if (declared.startsWith("image/") || declared === "application/pdf") return null;
  if (TEXT_TYPES.includes(declared)) return bytes.subarray(0, 8192).includes(0) ? null : declared;
  return takes(declared) ? declared : null;
}

/** Whether `type` is one of `accept`: an exact type or a family (`image/*`). */
export function accepts(accept: readonly string[], type: string): boolean {
  return accept.some((a) => a === type || (a.endsWith("/*") && type.startsWith(a.slice(0, -1))));
}

/** The name as stored: no folders, no control characters, at most 200 characters. */
function cleanName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const name = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return name === "" ? "file" : name;
}

/** `10 MB`, `1.5 MB`, `300 KB`: sizes in the messages. */
export function megabytes(bytes: number): string {
  if (bytes >= 1048576) return `${Math.round((bytes / 1048576) * 10) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** What a field of a row says about the files it holds: its name, the types it takes and its largest size, with the messages that refuse a file. */
export type FileField = { name: string; accept: readonly string[]; maxBytes: number; unknown: string; wrongType: string; tooBig: string };

/**
 * The files a validated body names: each must be an upload, of a type the field takes and no larger than its limit,
 * else a 400 naming the field. Returns the body, so a router can wrap its validate().
 */
export function checkFiles<T>(fields: readonly FileField[], body: T): T {
  const values = body as Record<string, unknown>;
  for (const f of fields) {
    const id = Object.hasOwn(values, f.name) ? values[f.name] : undefined;
    if (typeof id !== "string") continue;
    const meta = fileStore().describe(id);
    if (!meta) throw new HttpError(400, f.unknown, f.name);
    if (!accepts(f.accept, meta.contentType)) throw new HttpError(400, f.wrongType, f.name);
    if (meta.size > f.maxBytes) throw new HttpError(400, f.tooBig, f.name);
  }
  return body;
}

/**
 * With workspaces: each upload a body names must have been made in workspace `ws`, else the same 400 as for an id that
 * was never uploaded (an id from another workspace is not told apart from a made-up one).
 */
export function checkFilesIn<T>(ws: string, fields: readonly FileField[], body: T): T {
  const values = body as Record<string, unknown>;
  for (const f of fields) {
    const id = Object.hasOwn(values, f.name) ? values[f.name] : undefined;
    if (typeof id !== "string") continue;
    if (fileStore().describe(id)?.workspaceId !== ws) throw new HttpError(400, f.unknown, f.name);
  }
  return body;
}

// ---- the routes ----

export type FilesConfig = {
  /** The types any field of the app takes: an upload of another type is refused at once. */
  accept: readonly string[];
  /** The largest file any field takes. */
  maxBytes: number;
  /** Throws (a 401 or 403) when the caller may not upload: the app's permission check, when it has `auth`; absent: anyone. */
  check?: (res: express.Response) => void;
  /** With workspaces: the caller's open workspace (a 401 or 403 when there is none). An upload is kept in it; only it may read the upload. */
  workspace?: (res: express.Response) => string;
};

/** The request body, at most `limit` bytes of it kept: the rest is read and dropped, so the client can still be answered. */
async function readBody(req: express.Request, limit: number): Promise<{ bytes: Buffer; tooLarge: boolean }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
    else if (size > limit + 64 * 1048576) {
      req.destroy();
      break;
    }
  }
  return { bytes: Buffer.concat(chunks), tooLarge: size > limit };
}

/** `Content-Disposition` for a download: images and PDFs open in the page, anything else is saved. */
function disposition(meta: FileMeta): string {
  const inline = meta.contentType.startsWith("image/") || meta.contentType === "application/pdf";
  const fallback = meta.name.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(meta.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** Mounted at /files. */
export function filesRouter(config: FilesConfig): express.Router {
  const router = express.Router();
  // The multipart envelope (boundaries, headers) is a little larger than the file.
  const limit = config.maxBytes + 4096;

  router.post("/", async (req, res) => {
    config.check?.(res);
    const workspaceId = config.workspace?.(res);
    const type = req.get("content-type") ?? "";
    if (!/^multipart\/form-data\s*;/i.test(type)) throw new HttpError(400, "Send the file as multipart/form-data, in a part named file", "file");
    const { bytes: raw, tooLarge } = await readBody(req, limit);
    if (tooLarge) throw new HttpError(413, `The file can be at most ${megabytes(config.maxBytes)}`, "file");
    let part: unknown;
    try {
      part = (await new Response(new Uint8Array(raw), { headers: { "content-type": type } }).formData()).get("file");
    } catch {
      throw new HttpError(400, "The upload could not be read; send multipart/form-data with the file in a part named file", "file");
    }
    if (typeof part === "string" || part === null || part === undefined) throw new HttpError(400, "Choose a file to upload", "file");
    const bytes = Buffer.from(await (part as File).arrayBuffer());
    if (bytes.length === 0) throw new HttpError(400, "The file is empty", "file");
    if (bytes.length > config.maxBytes) throw new HttpError(413, `The file can be at most ${megabytes(config.maxBytes)}`, "file");
    const contentType = typeOf(bytes, (part as File).type, (t) => accepts(config.accept, t));
    if (contentType === null) throw new HttpError(400, "The file is not what its type says it is", "file");
    if (!accepts(config.accept, contentType)) throw new HttpError(400, `This app does not take ${contentType} files`, "file");
    const meta: FileMeta = { id: randomUUID(), name: cleanName((part as File).name), size: bytes.length, contentType, createdAt: new Date().toISOString(), ...(workspaceId === undefined ? {} : { workspaceId }) };
    await fileStore().put(meta, bytes);
    res.status(201).json({ id: meta.id, name: meta.name, size: meta.size, contentType: meta.contentType });
  });

  /** The upload `id`, or null: none, or (with workspaces) one made in another workspace. */
  const visible = (id: string, res: express.Response): FileMeta | null => {
    const ws = config.workspace?.(res);
    const meta = fileStore().describe(id);
    return meta && (ws === undefined || meta.workspaceId === ws) ? meta : null;
  };

  router.get("/:id/info", (req, res) => {
    const meta = visible(req.params.id, res);
    if (!meta) throw new HttpError(404, "File not found");
    res.json({ id: meta.id, name: meta.name, size: meta.size, contentType: meta.contentType });
  });

  router.get("/:id", async (req, res) => {
    const meta = visible(req.params.id, res);
    const stream = meta ? fileStore().open(meta.id) : null;
    if (!meta || !stream) throw new HttpError(404, "File not found");
    res.set({
      "Content-Type": meta.contentType,
      "Content-Length": String(meta.size),
      "Content-Disposition": disposition(meta),
      "X-Content-Type-Options": "nosniff",
      // The id never names other bytes, so a browser may keep them.
      "Cache-Control": "private, max-age=31536000, immutable",
      ...(meta.contentType.startsWith("image/") || meta.contentType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
    });
    try {
      await pipeline(stream as NodeJS.ReadableStream & AsyncIterable<Buffer>, res);
    } catch {
      // The client went away: nothing to answer.
    }
  });

  return router;
}
