'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendNoContent(res) {
  res.writeHead(204);
  res.end();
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
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) reject(new HttpError(413, 'request body too large'));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function readJson(req) {
  const text = await readBody(req);
  if (text.trim() === '') throw new HttpError(400, 'request body must be a JSON object');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'request body is not valid JSON');
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validates book fields from a request body.
 * On create (partial = false) every field is required.
 * On update (partial = true) only the fields present are validated.
 * Returns only the validated fields.
 */
function parseBookFields(input, partial) {
  if (!isPlainObject(input)) throw new HttpError(400, 'request body must be a JSON object');

  const fields = {};
  for (const key of ['title', 'author', 'isbn']) {
    if (partial && !(key in input)) continue;
    const value = input[key];
    if (typeof value !== 'string' || value.trim() === '') {
      throw new HttpError(400, `${key} must be a non-empty string`);
    }
    fields[key] = value.trim();
  }

  if (!partial || 'price' in input) {
    const value = input.price;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new HttpError(400, 'price must be a number greater than or equal to 0');
    }
    fields.price = value;
  }

  return fields;
}

function isbnInUse(books, isbn, exceptId) {
  for (const book of books.values()) {
    if (book.isbn === isbn && book.id !== exceptId) return true;
  }
  return false;
}

function createApp() {
  const books = new Map(); // id -> book

  async function listBooks(url, res) {
    const author = url.searchParams.get('author');
    let result = [...books.values()];
    if (author !== null) result = result.filter((book) => book.author === author);
    sendJson(res, 200, result);
  }

  async function createBook(req, res) {
    const fields = parseBookFields(await readJson(req), false);
    if (isbnInUse(books, fields.isbn)) {
      throw new HttpError(409, 'a book with this isbn already exists');
    }
    const book = { id: randomUUID(), ...fields };
    books.set(book.id, book);
    sendJson(res, 201, book);
  }

  function getBook(id, res) {
    const book = books.get(id);
    if (!book) throw new HttpError(404, 'book not found');
    sendJson(res, 200, book);
  }

  async function updateBook(id, req, res) {
    const fields = parseBookFields(await readJson(req), true);
    const book = books.get(id);
    if (!book) throw new HttpError(404, 'book not found');
    if (fields.isbn !== undefined && isbnInUse(books, fields.isbn, id)) {
      throw new HttpError(409, 'a book with this isbn already exists');
    }
    Object.assign(book, fields);
    sendJson(res, 200, book);
  }

  function deleteBook(id, res) {
    if (!books.delete(id)) throw new HttpError(404, 'book not found');
    sendNoContent(res);
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/books') {
      if (req.method === 'GET') return listBooks(url, res);
      if (req.method === 'POST') return createBook(req, res);
      throw new HttpError(405, 'method not allowed');
    }

    const match = /^\/books\/([^/]+)$/.exec(path);
    if (match) {
      const id = match[1];
      switch (req.method) {
        case 'GET':
          return getBook(id, res);
        case 'PATCH':
          return updateBook(id, req, res);
        case 'DELETE':
          return deleteBook(id, res);
        default:
          throw new HttpError(405, 'method not allowed');
      }
    }

    throw new HttpError(404, 'not found');
  }

  return http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message });
        else res.end();
        return;
      }
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal server error' });
      else res.end();
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => {
    console.log(`Book catalog API listening on port ${port}`);
  });
}

module.exports = { createApp };
