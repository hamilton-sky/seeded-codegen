'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

/** @type {Map<string, {id: string, sku: string, name: string, quantity: number}>} */
const items = new Map();
const skuIndex = new Map(); // sku -> id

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
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(json);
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
      if (raw.trim() === '') return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body;
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isValidQuantity = (v) => Number.isSafeInteger(v) && v >= 0;

function getItem(id) {
  const item = items.get(id);
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
}

// ---- handlers ----

function createItem(body) {
  body = requireObject(body);
  const { sku, name } = body;
  let { quantity } = body;
  if (!isNonEmptyString(sku)) throw new HttpError(400, 'sku is required and must be a non-empty string');
  if (!isNonEmptyString(name)) throw new HttpError(400, 'name is required and must be a non-empty string');
  if (quantity === undefined) quantity = 0;
  if (!isValidQuantity(quantity)) throw new HttpError(400, 'quantity must be an integer >= 0');
  if (skuIndex.has(sku)) throw new HttpError(409, `An item with sku '${sku}' already exists`);

  const item = { id: randomUUID(), sku, name, quantity };
  items.set(item.id, item);
  skuIndex.set(sku, item.id);
  return item;
}

function updateItem(id, body) {
  const item = getItem(id);
  body = requireObject(body);
  if ('sku' in body) throw new HttpError(400, 'sku cannot be changed');
  if ('id' in body && body.id !== item.id) throw new HttpError(400, 'id cannot be changed');
  if ('name' in body && !isNonEmptyString(body.name)) {
    throw new HttpError(400, 'name must be a non-empty string');
  }
  if ('quantity' in body && !isValidQuantity(body.quantity)) {
    throw new HttpError(400, 'quantity must be an integer >= 0');
  }
  if ('name' in body) item.name = body.name;
  if ('quantity' in body) item.quantity = body.quantity;
  return item;
}

function deleteItem(id) {
  const item = getItem(id);
  items.delete(id);
  skuIndex.delete(item.sku);
}

function adjustItem(id, body) {
  const item = getItem(id);
  body = requireObject(body);
  const { delta } = body;
  if (!Number.isSafeInteger(delta)) throw new HttpError(400, 'delta must be an integer');
  const next = item.quantity + delta;
  if (next < 0) {
    throw new HttpError(409, `Insufficient stock: quantity is ${item.quantity}, cannot apply delta ${delta}`);
  }
  if (!Number.isSafeInteger(next)) throw new HttpError(400, 'Resulting quantity is out of range');
  item.quantity = next;
  return item;
}

// ---- routing ----

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const method = req.method;

  if (parts[0] !== 'items' || parts.length > 3) throw new HttpError(404, 'Not found');

  if (parts.length === 1) {
    if (method === 'GET') return send(res, 200, [...items.values()]);
    if (method === 'POST') return send(res, 201, createItem(await readJson(req)));
    throw new HttpError(405, 'Method not allowed');
  }

  const id = parts[1];

  if (parts.length === 2) {
    if (method === 'GET') return send(res, 200, getItem(id));
    if (method === 'PATCH') return send(res, 200, updateItem(id, await readJson(req)));
    if (method === 'DELETE') {
      deleteItem(id);
      return send(res, 204);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (parts[2] === 'adjust') {
    if (method === 'POST') return send(res, 200, adjustItem(id, await readJson(req)));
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
