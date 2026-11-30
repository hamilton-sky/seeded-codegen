'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body) {
  if (status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        reject(new HttpError(413, 'request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'invalid JSON body'));
      }
    });
    req.on('error', () => reject(new HttpError(400, 'could not read request body')));
  });
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  return body;
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

function isValidQuantity(v) {
  return Number.isSafeInteger(v) && v >= 0;
}

function publicItem(item) {
  return { id: item.id, sku: item.sku, name: item.name, quantity: item.quantity };
}

/**
 * Creates the HTTP server and its in-memory store.
 * Each call returns an independent server with its own data.
 */
function createApp() {
  const items = new Map(); // id -> item
  const skus = new Map(); // sku -> id

  function findItem(id) {
    const item = items.get(id);
    if (!item) throw new HttpError(404, 'item not found');
    return item;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts[0] !== 'items') {
      throw new HttpError(404, 'route not found');
    }

    // /items
    if (parts.length === 1) {
      if (req.method === 'GET') {
        return send(res, 200, [...items.values()].map(publicItem));
      }
      if (req.method === 'POST') {
        const body = requireObject(await readJson(req));
        const { sku, name } = body;
        if (!isNonEmptyString(sku)) throw new HttpError(400, 'sku is required and must be a non-empty string');
        if (!isNonEmptyString(name)) throw new HttpError(400, 'name is required and must be a non-empty string');
        let quantity = 0;
        if (body.quantity !== undefined) {
          if (!isValidQuantity(body.quantity)) {
            throw new HttpError(400, 'quantity must be an integer greater than or equal to 0');
          }
          quantity = body.quantity;
        }
        if (skus.has(sku)) throw new HttpError(409, 'an item with this sku already exists');

        const item = { id: randomUUID(), sku, name, quantity };
        items.set(item.id, item);
        skus.set(sku, item.id);
        return send(res, 201, publicItem(item));
      }
      throw new HttpError(405, 'method not allowed');
    }

    // /items/:id
    if (parts.length === 2) {
      const id = decodeURIComponent(parts[1]);
      if (req.method === 'GET') {
        return send(res, 200, publicItem(findItem(id)));
      }
      if (req.method === 'PATCH') {
        const item = findItem(id);
        const body = requireObject(await readJson(req));
        if (Object.prototype.hasOwnProperty.call(body, 'sku')) {
          throw new HttpError(400, 'sku cannot be changed');
        }
        if (body.name !== undefined) {
          if (!isNonEmptyString(body.name)) throw new HttpError(400, 'name must be a non-empty string');
        }
        if (body.quantity !== undefined) {
          if (!isValidQuantity(body.quantity)) {
            throw new HttpError(400, 'quantity must be an integer greater than or equal to 0');
          }
        }
        if (body.name !== undefined) item.name = body.name;
        if (body.quantity !== undefined) item.quantity = body.quantity;
        return send(res, 200, publicItem(item));
      }
      if (req.method === 'DELETE') {
        const item = findItem(id);
        items.delete(item.id);
        skus.delete(item.sku);
        return send(res, 204);
      }
      throw new HttpError(405, 'method not allowed');
    }

    // /items/:id/adjust
    if (parts.length === 3 && parts[2] === 'adjust') {
      const id = decodeURIComponent(parts[1]);
      if (req.method !== 'POST') throw new HttpError(405, 'method not allowed');
      const item = findItem(id);
      const body = requireObject(await readJson(req));
      const { delta } = body;
      if (typeof delta !== 'number' || !Number.isSafeInteger(delta)) {
        throw new HttpError(400, 'delta must be an integer');
      }
      const next = item.quantity + delta;
      if (next < 0) {
        throw new HttpError(409, 'adjustment would make quantity negative');
      }
      item.quantity = next;
      return send(res, 200, publicItem(item));
    }

    throw new HttpError(404, 'route not found');
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        send(res, err.status, { error: err.message });
      } else {
        console.error(err);
        send(res, 500, { error: 'internal server error' });
      }
    });
  });
}

module.exports = { createApp };
