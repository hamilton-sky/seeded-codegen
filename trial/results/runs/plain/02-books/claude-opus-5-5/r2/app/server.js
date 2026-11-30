import http from 'node:http';
import { randomUUID } from 'node:crypto';

const books = new Map(); // id -> book

const STRING_FIELDS = ['title', 'author', 'isbn'];
const ALL_FIELDS = [...STRING_FIELDS, 'price'];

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

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw new HttpError(400, 'Request body must be a JSON object');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return data;
}

function validateField(name, value) {
  if (STRING_FIELDS.includes(name)) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new HttpError(400, `'${name}' must be a non-empty string`);
    }
    return value.trim();
  }
  if (name === 'price') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new HttpError(400, "'price' must be a number greater than or equal to 0");
    }
    return value;
  }
}

function isbnTaken(isbn, exceptId) {
  for (const book of books.values()) {
    if (book.isbn === isbn && book.id !== exceptId) return true;
  }
  return false;
}

async function createBook(req, res) {
  const body = await readJson(req);
  const book = { id: randomUUID() };
  for (const field of ALL_FIELDS) {
    if (body[field] === undefined) throw new HttpError(400, `'${field}' is required`);
    book[field] = validateField(field, body[field]);
  }
  if (isbnTaken(book.isbn)) throw new HttpError(409, 'A book with this ISBN already exists');
  books.set(book.id, book);
  send(res, 201, book);
}

function listBooks(res, url) {
  let result = [...books.values()];
  if (url.searchParams.has('author')) {
    const author = url.searchParams.get('author');
    result = result.filter((b) => b.author === author);
  }
  send(res, 200, result);
}

function getBookOr404(id) {
  const book = books.get(id);
  if (!book) throw new HttpError(404, 'Book not found');
  return book;
}

async function updateBook(req, res, id) {
  const book = getBookOr404(id);
  const body = await readJson(req);
  if ('id' in body && body.id !== book.id) throw new HttpError(400, "'id' cannot be changed");
  const updates = {};
  for (const field of ALL_FIELDS) {
    if (body[field] !== undefined) updates[field] = validateField(field, body[field]);
  }
  if (updates.isbn !== undefined && isbnTaken(updates.isbn, id)) {
    throw new HttpError(409, 'A book with this ISBN already exists');
  }
  Object.assign(book, updates);
  send(res, 200, book);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'books' || parts.length > 2) throw new HttpError(404, 'Not found');

  if (parts.length === 1) {
    if (req.method === 'GET') return listBooks(res, url);
    if (req.method === 'POST') return createBook(req, res);
    throw new HttpError(405, 'Method not allowed');
  }

  let id;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    throw new HttpError(404, 'Book not found');
  }
  switch (req.method) {
    case 'GET':
      return send(res, 200, getBookOr404(id));
    case 'PATCH':
      return updateBook(req, res, id);
    case 'DELETE':
      getBookOr404(id);
      books.delete(id);
      return send(res, 204);
    default:
      throw new HttpError(405, 'Method not allowed');
  }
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
