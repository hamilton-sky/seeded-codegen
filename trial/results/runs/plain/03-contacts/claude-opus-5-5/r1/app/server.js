'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const contacts = new Map();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;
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
      if (raw.trim() === '') return reject(new HttpError(400, 'Request body is required'));
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function validateContact(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Body must be a JSON object');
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
  const v = params.get(key);
  if (!/^\d+$/.test(v)) {
    throw new HttpError(400, `${key} must be a non-negative integer`);
  }
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new HttpError(400, `${key} is too large`);
  return n;
}

function compareContacts(a, b) {
  const an = a.name.toLowerCase();
  const bn = b.name.toLowerCase();
  if (an < bn) return -1;
  if (an > bn) return 1;
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return a._seq - b._seq;
}

function publicContact(c) {
  const { _seq, ...rest } = c;
  return rest;
}

let seq = 0;

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'contacts' || parts.length > 2) {
    throw new HttpError(404, 'Not found');
  }

  if (parts.length === 1) {
    if (req.method === 'POST') {
      const data = validateContact(await readJson(req));
      const contact = { id: randomUUID(), ...data, _seq: seq++ };
      contacts.set(contact.id, contact);
      return send(res, 201, publicContact(contact));
    }
    if (req.method === 'GET') {
      const limit = parseNonNegInt(url.searchParams, 'limit', 20);
      const offset = parseNonNegInt(url.searchParams, 'offset', 0);
      if (limit > 100) throw new HttpError(400, 'limit must be at most 100');
      const all = [...contacts.values()].sort(compareContacts);
      const items = all.slice(offset, offset + limit).map(publicContact);
      return send(res, 200, { items, total: all.length });
    }
    throw new HttpError(405, 'Method not allowed');
  }

  let id;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    throw new HttpError(404, 'Contact not found');
  }
  const contact = contacts.get(id);
  if (req.method === 'GET') {
    if (!contact) throw new HttpError(404, 'Contact not found');
    return send(res, 200, publicContact(contact));
  }
  if (req.method === 'DELETE') {
    if (!contact) throw new HttpError(404, 'Contact not found');
    contacts.delete(id);
    return send(res, 204);
  }
  throw new HttpError(405, 'Method not allowed');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Internal server error' });
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Contacts API listening on port ${port}`);
});
