'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------

/** @type {Map<string, {id: string, sku: string, name: string, quantity: number}>} */
const items = new Map();
/** @type {Map<string, string>} sku -> id, for uniqueness checks */
const skuIndex = new Map();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function sendError(res, status, message) {
  send(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (raw.trim() === '') {
    throw new HttpError(400, 'request body must be JSON');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  return body;
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function validateQuantity(v) {
  if (!Number.isInteger(v) || v < 0) {
    throw new HttpError(400, 'quantity must be an integer of 0 or more');
  }
  return v;
}

function publicItem(item) {
  return { ...item };
}

function findItem(id) {
  const item = items.get(id);
  if (!item) {
    throw new HttpError(404, `item not found: ${id}`);
  }
  return item;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function createItem(req, res) {
  const body = requireObject(await readJson(req));

  if (!isNonEmptyString(body.sku)) {
    throw new HttpError(400, 'sku is required and must be a non-empty string');
  }
  if (!isNonEmptyString(body.name)) {
    throw new HttpError(400, 'name is required and must be a non-empty string');
  }
  const quantity = body.quantity === undefined ? 0 : validateQuantity(body.quantity);

  if (skuIndex.has(body.sku)) {
    throw new HttpError(409, `sku already exists: ${body.sku}`);
  }

  const item = { id: randomUUID(), sku: body.sku, name: body.name, quantity };
  items.set(item.id, item);
  skuIndex.set(item.sku, item.id);
  send(res, 201, publicItem(item));
}

function listItems(_req, res) {
  send(res, 200, [...items.values()].map(publicItem));
}

function getItem(_req, res, id) {
  send(res, 200, publicItem(findItem(id)));
}

async function patchItem(req, res, id) {
  const item = findItem(id);
  const body = requireObject(await readJson(req));

  if (Object.prototype.hasOwnProperty.call(body, 'sku')) {
    throw new HttpError(400, 'sku cannot be changed');
  }

  if (body.name !== undefined) {
    if (!isNonEmptyString(body.name)) {
      throw new HttpError(400, 'name must be a non-empty string');
    }
  }
  if (body.quantity !== undefined) {
    validateQuantity(body.quantity);
  }

  if (body.name !== undefined) item.name = body.name;
  if (body.quantity !== undefined) item.quantity = body.quantity;

  send(res, 200, publicItem(item));
}

function deleteItem(_req, res, id) {
  const item = findItem(id);
  items.delete(id);
  skuIndex.delete(item.sku);
  send(res, 204);
}

async function adjustItem(req, res, id) {
  const item = findItem(id);
  const body = requireObject(await readJson(req));

  if (!Number.isInteger(body.delta)) {
    throw new HttpError(400, 'delta must be an integer');
  }

  const next = item.quantity + body.delta;
  if (next < 0) {
    throw new HttpError(
      409,
      `insufficient stock: quantity ${item.quantity} cannot be adjusted by ${body.delta}`,
    );
  }

  item.quantity = next;
  send(res, 200, publicItem(item));
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

const ID_SEGMENT = '([^/]+)';
const routes = [
  { method: 'POST', pattern: /^\/items\/?$/, handler: createItem },
  { method: 'GET', pattern: /^\/items\/?$/, handler: listItems },
  { method: 'GET', pattern: new RegExp(`^/items/${ID_SEGMENT}/?$`), handler: getItem },
  { method: 'PATCH', pattern: new RegExp(`^/items/${ID_SEGMENT}/?$`), handler: patchItem },
  { method: 'DELETE', pattern: new RegExp(`^/items/${ID_SEGMENT}/?$`), handler: deleteItem },
  { method: 'POST', pattern: new RegExp(`^/items/${ID_SEGMENT}/adjust/?$`), handler: adjustItem },
];

function decodeId(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(404, `item not found: ${raw}`);
  }
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  let pathMatched = false;
  for (const route of routes) {
    const match = route.pattern.exec(path);
    if (!match) continue;
    pathMatched = true;
    if (route.method !== req.method) continue;

    const args = match.slice(1).map(decodeId);
    return route.handler(req, res, ...args);
  }

  if (pathMatched) {
    throw new HttpError(405, `method ${req.method} not allowed`);
  }
  throw new HttpError(404, `route not found: ${req.method} ${path}`);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendError(res, err.status, err.message);
        else res.end();
        return;
      }
      console.error(err);
      if (!res.headersSent) sendError(res, 500, 'internal server error');
      else res.end();
    }
  });
}

function start(port = process.env.PORT || 3000) {
  const server = createServer();
  server.listen(Number(port), () => {
    console.log(`inventory API listening on port ${server.address().port}`);
  });
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { createServer, start, _items: items, _skuIndex: skuIndex };
