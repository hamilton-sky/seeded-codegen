'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const contacts = new Map(); // id -> contact (insertion order preserved)

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]+$/;
const NON_NEG_INT_RE = /^\d+$/;
const MAX_BODY = 1024 * 1024;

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
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        reject(new HttpError(400, 'Request body must be a JSON object'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function validateContact(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  const { name, email, phone } = body;
  if (typeof name !== 'string' || name.trim() === '') {
    throw new HttpError(400, 'name is required and must be a non-blank string');
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    throw new HttpError(400, 'email is required and must be a valid email address');
  }
  if (phone !== undefined && phone !== null && typeof phone !== 'string') {
    throw new HttpError(400, 'phone must be a string');
  }
  const contact = { name: name.trim(), email: email.trim() };
  if (typeof phone === 'string') contact.phone = phone;
  return contact;
}

function parseNonNegInt(params, key, def) {
  if (!params.has(key)) return def;
  const raw = params.get(key);
  if (!NON_NEG_INT_RE.test(raw)) {
    throw new HttpError(400, `${key} must be a non-negative integer`);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) {
    throw new HttpError(400, `${key} must be a non-negative integer`);
  }
  return n;
}

function compareByName(a, b) {
  const x = a.name.toLowerCase();
  const y = b.name.toLowerCase();
  if (x < y) return -1;
  if (x > y) return 1;
  return 0;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'contacts' || parts.length > 2) {
    throw new HttpError(404, 'Not found');
  }

  if (parts.length === 1) {
    if (req.method === 'GET') {
      const limit = parseNonNegInt(url.searchParams, 'limit', 20);
      if (limit > 100) throw new HttpError(400, 'limit must not exceed 100');
      const offset = parseNonNegInt(url.searchParams, 'offset', 0);
      const all = [...contacts.values()].sort(compareByName);
      send(res, 200, { items: all.slice(offset, offset + limit), total: all.length });
      return;
    }
    if (req.method === 'POST') {
      const data = validateContact(await readJson(req));
      const contact = { id: randomUUID(), ...data };
      contacts.set(contact.id, contact);
      send(res, 201, contact);
      return;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  const id = decodeURIComponent(parts[1]);
  if (req.method === 'GET') {
    const contact = contacts.get(id);
    if (!contact) throw new HttpError(404, 'Contact not found');
    send(res, 200, contact);
    return;
  }
  if (req.method === 'DELETE') {
    if (!contacts.delete(id)) throw new HttpError(404, 'Contact not found');
    send(res, 204);
    return;
  }
  throw new HttpError(405, 'Method not allowed');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (res.headersSent) return;
    if (err instanceof HttpError) {
      send(res, err.status, { error: err.message });
    } else if (err instanceof URIError) {
      send(res, 404, { error: 'Not found' });
    } else {
      console.error(err);
      send(res, 500, { error: 'Internal server error' });
    }
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Contacts API listening on port ${port}`);
});
