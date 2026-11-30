import http from 'node:http';
import { randomUUID } from 'node:crypto';

const books = new Map(); // id -> book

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

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw new HttpError(400, 'Request body is required');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return data;
}

const STRING_FIELDS = ['title', 'author', 'isbn'];
const FIELDS = [...STRING_FIELDS, 'price'];

function validateField(name, value) {
  if (STRING_FIELDS.includes(name)) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new HttpError(400, `"${name}" must be a non-empty string`);
    }
    return value;
  }
  if (name === 'price') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new HttpError(400, '"price" must be a number greater than or equal to 0');
    }
    return value;
  }
}

function isbnTaken(isbn, exceptId) {
  for (const b of books.values()) {
    if (b.isbn === isbn && b.id !== exceptId) return true;
  }
  return false;
}

function getBook(id) {
  const book = books.get(id);
  if (!book) throw new HttpError(404, 'Book not found');
  return book;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'books' || parts.length > 2) {
    throw new HttpError(404, 'Not found');
  }

  if (parts.length === 1) {
    if (req.method === 'GET') {
      let list = [...books.values()];
      if (url.searchParams.has('author')) {
        const author = url.searchParams.get('author');
        list = list.filter((b) => b.author === author);
      }
      return send(res, 200, list);
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      const book = {};
      for (const f of FIELDS) {
        if (body[f] === undefined) throw new HttpError(400, `"${f}" is required`);
        book[f] = validateField(f, body[f]);
      }
      if (isbnTaken(book.isbn)) {
        throw new HttpError(409, 'A book with this ISBN already exists');
      }
      const created = { id: randomUUID(), ...book };
      books.set(created.id, created);
      return send(res, 201, created);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  let id;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    throw new HttpError(404, 'Book not found');
  }

  if (req.method === 'GET') {
    return send(res, 200, getBook(id));
  }
  if (req.method === 'PATCH') {
    const book = getBook(id);
    const body = await readJson(req);
    const updates = {};
    for (const f of FIELDS) {
      if (body[f] !== undefined) updates[f] = validateField(f, body[f]);
    }
    if (updates.isbn !== undefined && isbnTaken(updates.isbn, id)) {
      throw new HttpError(409, 'A book with this ISBN already exists');
    }
    Object.assign(book, updates);
    return send(res, 200, book);
  }
  if (req.method === 'DELETE') {
    getBook(id);
    books.delete(id);
    return send(res, 204);
  }
  throw new HttpError(405, 'Method not allowed');
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    if (err instanceof HttpError) {
      send(res, err.status, { error: err.message });
    } else {
      console.error(err);
      send(res, 500, { error: 'Internal server error' });
    }
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Bookstore API listening on port ${port}`);
});
