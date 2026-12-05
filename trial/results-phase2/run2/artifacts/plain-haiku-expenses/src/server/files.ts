import { randomUUID } from 'node:crypto';
import express from 'express';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { files } from '../db/schema.ts';
import { isReceiptType } from '../shared/expense.ts';
import { HttpError, requireCaller } from './http.ts';
import { serialized } from './lock.ts';

export function filesRouter(db: Db): express.Router {
  const router = express.Router();

  // Receipts are uploaded first, as multipart form data with the file under `file`.
  router.post('/', express.raw({ type: 'multipart/form-data', limit: '12mb' }), async (req, res) => {
    requireCaller(req);
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let form: FormData;
    try {
      form = await new Response(raw, {
        headers: { 'content-type': String(req.headers['content-type'] ?? '') },
      }).formData();
    } catch {
      throw new HttpError(400, 'Send the receipt as a multipart form with a file field');
    }
    const part = form.get('file');
    if (!(part instanceof File)) throw new HttpError(400, 'Missing file field');
    const contentType = part.type.split(';')[0].trim().toLowerCase();
    if (!isReceiptType(contentType)) throw new HttpError(400, 'A receipt must be an image or a PDF');
    const data = new Uint8Array(await part.arrayBuffer());
    const id = randomUUID();
    await serialized(async () => {
      await db.insert(files).values({ id, name: part.name, size: data.length, contentType, data });
    });
    res.status(201).json({ id, name: part.name, size: data.length, contentType });
  });

  router.get('/:id', async (req, res) => {
    const [row] = await db.select().from(files).where(eq(files.id, req.params.id));
    if (!row) throw new HttpError(404, 'No such file');
    const safeName = row.name.replace(/[^\w. -]/g, '_');
    res.setHeader('Content-Type', row.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(row.data));
  });

  return router;
}
