'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

// In-memory storage. Books are keyed by server-generated id.
const books = new Map();
// ISBN -> id, used to enforce uniqueness in O(1).
const isbnIndex = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
  res.writeHead(status, headers);
  res.end(payload);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req) {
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
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        reject(new HttpError(400, 'request body must be a JSON object'));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        reject(new HttpError(400, 'request body is not valid JSON'));
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        reject(new HttpError(400, 'request body must be a JSON object'));
        return;
      }
      resolve(parsed);
    });
    req.on('error', reject);
  });
}

// Validates the provided fields. When `partial` is true, only fields that are
// present are validated (used by PATCH). Returns a clean object of the fields.
function validateBookFields(input, partial) {
  const out = {};
  const errors = [];

  const stringFields = ['title', 'author', 'isbn'];
  for (const field of stringFields) {
    if (partial && !(field in input)) continue;
    const value = input[field];
    if (typeof value !== 'string' || value.trim() === '') {
      errors.push(`${field} must be a non-empty string`);
    } else {
      out[field] = value.trim();
    }
  }

  if (!partial || 'price' in input) {
    const price = input.price;
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
      errors.push('price must be a number greater than or equal to 0');
    } else {
      out.price = price;
    }
  }

  if (errors.length > 0) {
    throw new HttpError(400, errors.join('; '));
  }
  return out;
}

function assertIsbnAvailable(isbn, selfId) {
  const holder = isbnIndex.get(isbn);
  if (holder !== undefined && holder !== selfId) {
    throw new HttpError(409, `a book with isbn ${isbn} already exists`);
  }
}

function createBook(input) {
  const fields = validateBookFields(input, false);
  assertIsbnAvailable(fields.isbn, null);

  const book = { id: randomUUID(), ...fields };
  books.set(book.id, book);
  isbnIndex.set(book.isbn, book.id);
  return book;
}

function listBooks(author) {
  const all = [...books.values()];
  if (author === null) return all;
  return all.filter((b) => b.author === author);
}

function getBook(id) {
  const book = books.get(id);
  if (!book) throw new HttpError(404, `book ${id} not found`);
  return book;
}

function updateBook(id, input) {
  const existing = getBook(id);
  const fields = validateBookFields(input, true);

  if (fields.isbn !== undefined && fields.isbn !== existing.isbn) {
    assertIsbnAvailable(fields.isbn, id);
  }

  const updated = { ...existing, ...fields, id };
  books.set(id, updated);
  if (updated.isbn !== existing.isbn) {
    isbnIndex.delete(existing.isbn);
    isbnIndex.set(updated.isbn, id);
  }
  return updated;
}

function deleteBook(id) {
  const existing = getBook(id);
  books.delete(id);
  isbnIndex.delete(existing.isbn);
}

const BOOK_ID_PATH = /^\/books\/([^/]+)$/;

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname, searchParams } = url;

  if (pathname === '/books') {
    if (req.method === 'GET') {
      const author = searchParams.has('author') ? searchParams.get('author') : null;
      return sendJson(res, 200, listBooks(author));
    }
    if (req.method === 'POST') {
      const input = await readJsonBody(req);
      return sendJson(res, 201, createBook(input));
    }
    return sendError(res, 405, 'method not allowed');
  }

  const match = BOOK_ID_PATH.exec(pathname);
  if (match) {
    const id = decodeURIComponent(match[1]);
    if (req.method === 'GET') {
      return sendJson(res, 200, getBook(id));
    }
    if (req.method === 'PATCH') {
      // Check the book exists before reading the body so an unknown id is a 404.
      getBook(id);
      const input = await readJsonBody(req);
      return sendJson(res, 200, updateBook(id, input));
    }
    if (req.method === 'DELETE') {
      deleteBook(id);
      return sendJson(res, 204);
    }
    return sendError(res, 405, 'method not allowed');
  }

  return sendError(res, 404, 'not found');
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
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

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`bookstore catalog API listening on port ${port}`);
});

module.exports = server;
