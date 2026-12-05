import { Router, type Request } from 'express';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { files } from '../db/schema.ts';
import { HttpError, requireCaller } from './http.ts';

const MAX_BYTES = 10 * 1024 * 1024;

async function readBody(req: Request): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buf.length;
    if (size > MAX_BYTES) throw new HttpError(400, 'the file is larger than 10 MB');
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function filesRouter(db: Db): Router {
  const router = Router();

  // Photos are uploaded first, as a multipart form with the file under "file"; the answer's id is then attached to a work order.
  router.post('/', async (req, res) => {
    requireCaller(req);
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.startsWith('multipart/form-data')) throw new HttpError(400, 'send the photo as multipart/form-data');
    const body = await readBody(req);

    let form: FormData;
    try {
      form = await new Response(new Uint8Array(body), { headers: { 'content-type': contentType } }).formData();
    } catch {
      throw new HttpError(400, 'the body is not a valid multipart form');
    }
    const file = form.get('file');
    if (!(file instanceof File)) throw new HttpError(400, 'send the photo in a form field named file');
    if (!file.type.startsWith('image/')) throw new HttpError(400, 'the upload must be an image');

    const id = randomUUID();
    await db.insert(files).values({
      id,
      filename: file.name || 'upload',
      mimeType: file.type,
      data: new Uint8Array(await file.arrayBuffer()),
      createdAt: new Date(),
    });
    res.status(201).json({ id, filename: file.name || 'upload', mimeType: file.type });
  });

  router.get('/:id', async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, 'file not found');
    res.type(row.mimeType).send(Buffer.from(row.data));
  });

  return router;
}
