import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import type { Db } from '../db/client.ts';
import { files } from '../db/schema.ts';
import { badRequest, notFound, requireUser } from './http.ts';
import { findFile } from './queries.ts';

export function fileRouter(db: Db): Router {
  const router = Router();

  // The receipt upload: a multipart form with the file under "file".
  router.post('/', express.raw({ type: 'multipart/form-data', limit: '12mb' }), async (req, res) => {
    requireUser(req);
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body)) throw badRequest('send a multipart form with the file under "file"');

    let form: FormData;
    try {
      const contentType = req.headers['content-type'] ?? '';
      form = await new Response(new Uint8Array(body), { headers: { 'content-type': contentType } }).formData();
    } catch {
      throw badRequest('send a multipart form with the file under "file"');
    }

    const entry = form.get('file');
    if (!(entry instanceof File)) throw badRequest('a file is required under "file"');
    if (entry.size === 0) throw badRequest('the file is empty');
    if (!(entry.type.startsWith('image/') || entry.type === 'application/pdf')) {
      throw badRequest('a receipt must be an image or a PDF');
    }

    const bytes = Buffer.from(await entry.arrayBuffer());
    const row = {
      id: randomUUID(),
      name: entry.name || 'receipt',
      size: bytes.length,
      contentType: entry.type,
      data: bytes.toString('base64'),
    };
    await db.insert(files).values(row);
    res.status(201).json({ id: row.id, name: row.name, size: row.size, contentType: row.contentType });
  });

  router.get('/:id', async (req, res) => {
    const row = await findFile(db, req.params.id);
    if (!row) throw notFound('no such file');
    res.setHeader('Content-Type', row.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${row.name.replace(/"/g, '')}"`);
    res.send(Buffer.from(row.data, 'base64'));
  });

  return router;
}
