import { randomUUID } from 'node:crypto';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// something@something.tld: no whitespace or extra '@', and the domain must
// contain at least one dot with non-empty labels on both sides.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const collator = new Intl.Collator('en', { sensitivity: 'base', usage: 'sort' });

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function send(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'request body too large'));
        req.resume(); // drain the rest so the response can be sent
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function validateContact(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'body must be a JSON object');
  }

  const { name, email, phone } = input;

  if (typeof name !== 'string' || name.trim() === '') {
    throw new HttpError(400, 'name is required and must be a non-blank string');
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    throw new HttpError(400, 'email is required and must be a valid email address');
  }
  if (phone !== undefined && phone !== null && typeof phone !== 'string') {
    throw new HttpError(400, 'phone must be a string when provided');
  }

  const contact = { name: name.trim(), email: email.trim() };
  if (typeof phone === 'string') {
    contact.phone = phone;
  }
  return contact;
}

// Accepts only plain non-negative integers in the query string.
function parseNonNegativeInt(value, field, fallback) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new HttpError(400, `${field} must be a non-negative integer`);
  }
  return Number(value);
}

function parsePaging(searchParams) {
  for (const field of ['limit', 'offset']) {
    if (searchParams.getAll(field).length > 1) {
      throw new HttpError(400, `${field} must be given at most once`);
    }
  }

  const limit = parseNonNegativeInt(searchParams.get('limit'), 'limit', DEFAULT_LIMIT);
  const offset = parseNonNegativeInt(searchParams.get('offset'), 'offset', 0);

  if (limit > MAX_LIMIT) {
    throw new HttpError(400, `limit must be at most ${MAX_LIMIT}`);
  }
  return { limit, offset };
}

export function createApp() {
  // Insertion-ordered store; ids are server-generated strings.
  const contacts = new Map();

  function publicView(contact) {
    return { ...contact };
  }

  async function handle(req, res, url) {
    const segments = url.pathname.split('/').filter(Boolean);

    if (segments[0] !== 'contacts' || segments.length > 2) {
      throw new HttpError(404, 'not found');
    }

    // /contacts
    if (segments.length === 1) {
      if (req.method === 'GET') {
        const { limit, offset } = parsePaging(url.searchParams);
        const sorted = [...contacts.values()].sort((a, b) =>
          collator.compare(a.name, b.name),
        );
        const items = sorted.slice(offset, offset + limit).map(publicView);
        return send(res, 200, { items, total: sorted.length });
      }
      if (req.method === 'POST') {
        const raw = await readBody(req);
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new HttpError(400, 'body must be valid JSON');
        }
        const fields = validateContact(parsed);
        const contact = { id: randomUUID(), ...fields };
        contacts.set(contact.id, contact);
        return send(res, 201, publicView(contact));
      }
      throw new HttpError(405, 'method not allowed', { Allow: 'GET, POST' });
    }

    // /contacts/:id
    let id;
    try {
      id = decodeURIComponent(segments[1]);
    } catch {
      throw new HttpError(404, 'contact not found');
    }
    if (req.method === 'GET' || req.method === 'DELETE') {
      const contact = contacts.get(id);
      if (!contact) {
        throw new HttpError(404, 'contact not found');
      }
      if (req.method === 'GET') {
        return send(res, 200, publicView(contact));
      }
      contacts.delete(id);
      return send(res, 204);
    }
    throw new HttpError(405, 'method not allowed', { Allow: 'GET, DELETE' });
  }

  return async function requestListener(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      await handle(req, res, url);
    } catch (err) {
      if (err instanceof HttpError) {
        return send(res, err.status, { error: err.message }, err.headers);
      }
      console.error(err);
      return send(res, 500, { error: 'internal server error' });
    }
  };
}
