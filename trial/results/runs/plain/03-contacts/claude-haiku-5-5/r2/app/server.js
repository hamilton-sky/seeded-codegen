'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
// "something@something.tld": no spaces or extra @, and a dot followed by a TLD in the domain.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NON_NEGATIVE_INT_RE = /^\d+$/;

// In-memory store: id -> contact
const contacts = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function sendEmpty(res, status) {
  res.writeHead(status);
  res.end();
}

function sendError(res, status, message, extraHeaders = {}) {
  sendJson(res, status, { error: message }, extraHeaders);
}

function readBody(req) {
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
      if (!tooLarge) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function readJsonObject(req) {
  const raw = await readBody(req);
  if (raw.trim() === '') {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'request body is not valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  return parsed;
}

function validateContactInput(input) {
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    throw new HttpError(400, 'name is required and must be a non-blank string');
  }
  if (typeof input.email !== 'string' || !EMAIL_RE.test(input.email.trim())) {
    throw new HttpError(400, 'email is required and must be a valid email address');
  }
  if (input.phone !== undefined && input.phone !== null && typeof input.phone !== 'string') {
    throw new HttpError(400, 'phone must be a string when provided');
  }

  const contact = {
    name: input.name.trim(),
    email: input.email.trim(),
  };
  if (typeof input.phone === 'string') {
    contact.phone = input.phone;
  }
  return contact;
}

function parseListParam(params, name, { defaultValue, max }) {
  const raw = params.get(name);
  if (raw === null) return defaultValue;
  if (!NON_NEGATIVE_INT_RE.test(raw)) {
    throw new HttpError(400, `${name} must be a non-negative integer`);
  }
  const value = Number(raw);
  if (max !== undefined && value > max) {
    throw new HttpError(400, `${name} must be at most ${max}`);
  }
  return value;
}

function compareByName(a, b) {
  const an = a.name.toLowerCase();
  const bn = b.name.toLowerCase();
  if (an < bn) return -1;
  if (an > bn) return 1;
  // Stable, deterministic order for equal names.
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function handleListContacts(url, res) {
  const limit = parseListParam(url.searchParams, 'limit', { defaultValue: DEFAULT_LIMIT, max: MAX_LIMIT });
  const offset = parseListParam(url.searchParams, 'offset', { defaultValue: 0 });

  const sorted = [...contacts.values()].sort(compareByName);
  const items = sorted.slice(offset, offset + limit);
  sendJson(res, 200, { items, total: sorted.length });
}

async function handleCreateContact(req, res) {
  const input = await readJsonObject(req);
  const fields = validateContactInput(input);
  const contact = { id: randomUUID(), ...fields };
  contacts.set(contact.id, contact);
  sendJson(res, 201, contact, { Location: `/contacts/${encodeURIComponent(contact.id)}` });
}

function handleGetContact(id, res) {
  const contact = contacts.get(id);
  if (!contact) throw new HttpError(404, 'contact not found');
  sendJson(res, 200, contact);
}

function handleDeleteContact(id, res) {
  if (!contacts.has(id)) throw new HttpError(404, 'contact not found');
  contacts.delete(id);
  sendEmpty(res, 204);
}

function routeNotFound() {
  return new HttpError(404, 'not found');
}

function methodNotAllowed(allowed) {
  const err = new HttpError(405, 'method not allowed');
  err.allow = allowed;
  return err;
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const segments = url.pathname.split('/').filter((s) => s !== '');

  if (segments[0] !== 'contacts' || segments.length > 2) {
    throw routeNotFound();
  }

  if (segments.length === 1) {
    if (req.method === 'GET') return handleListContacts(url, res);
    if (req.method === 'POST') return handleCreateContact(req, res);
    throw methodNotAllowed('GET, POST');
  }

  let id;
  try {
    id = decodeURIComponent(segments[1]);
  } catch {
    throw new HttpError(404, 'contact not found');
  }

  if (req.method === 'GET') return handleGetContact(id, res);
  if (req.method === 'DELETE') return handleDeleteContact(id, res);
  throw methodNotAllowed('GET, DELETE');
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof HttpError) {
      const extra = err.status === 413 ? { Connection: 'close' } : {};
      if (err.allow) extra.Allow = err.allow;
      sendError(res, err.status, err.message, extra);
      return;
    }
    console.error(err);
    sendError(res, 500, 'internal server error');
  });
});

if (require.main === module) {
  const rawPort = process.env.PORT;
  const port = rawPort === undefined || rawPort === '' ? 3000 : Number(rawPort);
  server.listen(port, () => {
    console.log(`Contacts API listening on port ${port}`);
  });
}

module.exports = { server };
