'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const items = new Map(); // id -> item

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    res.end();
    return;
  }
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
  });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') return reject(new HttpError(400, 'Request body must be a JSON object'));
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return reject(new HttpError(400, 'Invalid JSON body'));
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return reject(new HttpError(400, 'Request body must be a JSON object'));
      }
      resolve(parsed);
    });
    req.on('error', reject);
  });
}

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function validateName(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new HttpError(400, 'name is required and must be a non-empty string');
  }
}

function validateQuantity(q) {
  if (typeof q !== 'number' || !Number.isInteger(q) || q < 0) {
    throw new HttpError(400, 'quantity must be an integer greater than or equal to 0');
  }
}

function skuTaken(sku, exceptId) {
  for (const item of items.values()) {
    if (item.sku === sku && item.id !== exceptId) return true;
  }
  return false;
}

function getItem(id) {
  const item = items.get(id);
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
}

async function createItem(req, res) {
  const body = await readJson(req);
  if (typeof body.sku !== 'string' || body.sku.trim() === '') {
    throw new HttpError(400, 'sku is required and must be a non-empty string');
  }
  validateName(body.name);
  let quantity = 0;
  if (has(body, 'quantity')) {
    validateQuantity(body.quantity);
    quantity = body.quantity;
  }
  if (skuTaken(body.sku)) throw new HttpError(409, 'An item with this sku already exists');
  const item = { id: crypto.randomUUID(), sku: body.sku, name: body.name, quantity };
  items.set(item.id, item);
  send(res, 201, item);
}

async function updateItem(req, res, id) {
  const item = getItem(id);
  const body = await readJson(req);
  if (has(body, 'sku')) throw new HttpError(400, 'sku cannot be changed');
  if (has(body, 'id')) throw new HttpError(400, 'id cannot be changed');
  if (has(body, 'name')) validateName(body.name);
  if (has(body, 'quantity')) validateQuantity(body.quantity);
  if (has(body, 'name')) item.name = body.name;
  if (has(body, 'quantity')) item.quantity = body.quantity;
  send(res, 200, item);
}

async function adjustItem(req, res, id) {
  const item = getItem(id);
  const body = await readJson(req);
  const { delta } = body;
  if (typeof delta !== 'number' || !Number.isInteger(delta)) {
    throw new HttpError(400, 'delta must be an integer');
  }
  const next = item.quantity + delta;
  if (!Number.isSafeInteger(next)) throw new HttpError(400, 'delta out of range');
  if (next < 0) throw new HttpError(409, 'Insufficient stock: quantity cannot go below 0');
  item.quantity = next;
  send(res, 200, item);
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const method = req.method;

  if (parts[0] !== 'items' || parts.length > 3) throw new HttpError(404, 'Not found');

  if (parts.length === 1) {
    if (method === 'GET') return send(res, 200, [...items.values()]);
    if (method === 'POST') return createItem(req, res);
    throw new HttpError(405, 'Method not allowed');
  }

  const id = parts[1];
  if (parts.length === 2) {
    if (method === 'GET') return send(res, 200, getItem(id));
    if (method === 'PATCH') return updateItem(req, res, id);
    if (method === 'DELETE') {
      getItem(id);
      items.delete(id);
      return send(res, 204);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (parts[2] === 'adjust') {
    if (method === 'POST') return adjustItem(req, res, id);
    throw new HttpError(405, 'Method not allowed');
  }
  throw new HttpError(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (err instanceof HttpError) {
      send(res, err.status, { error: err.message });
    } else if (err instanceof URIError) {
      send(res, 400, { error: 'Malformed URL' });
    } else {
      console.error(err);
      send(res, 500, { error: 'Internal server error' });
    }
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Inventory API listening on port ${port}`);
});
