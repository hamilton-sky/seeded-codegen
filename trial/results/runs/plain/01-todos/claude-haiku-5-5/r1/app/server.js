'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

// In-memory store. Insertion order is preserved by Map.
const todos = new Map();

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

function readJsonBody(req) {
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
    req.on('error', reject);
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') {
        reject(new HttpError(400, 'request body must be JSON'));
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'request body must be valid JSON'));
      }
    });
  });
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  return body;
}

function validateTitle(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'title must be a string');
  }
  const title = value.trim();
  if (title === '') {
    throw new HttpError(400, 'title must not be blank');
  }
  return title;
}

function validateCompleted(value) {
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'completed must be a boolean');
  }
  return value;
}

function findTodo(id) {
  const todo = todos.get(id);
  if (!todo) {
    throw new HttpError(404, `todo not found: ${id}`);
  }
  return todo;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'todos' || parts.length > 2) {
    throw new HttpError(404, 'not found');
  }

  const id = parts[1];

  if (id === undefined) {
    if (req.method === 'GET') {
      return send(res, 200, Array.from(todos.values()));
    }
    if (req.method === 'POST') {
      const body = requireObject(await readJsonBody(req));
      const todo = {
        id: randomUUID(),
        title: validateTitle(body.title),
        completed: false,
      };
      todos.set(todo.id, todo);
      return send(res, 201, todo);
    }
    throw new HttpError(405, 'method not allowed');
  }

  if (req.method === 'GET') {
    return send(res, 200, findTodo(id));
  }

  if (req.method === 'PUT') {
    const existing = findTodo(id);
    const body = requireObject(await readJsonBody(req));
    const updated = {
      id: existing.id,
      title: validateTitle(body.title),
      completed: validateCompleted(body.completed),
    };
    todos.set(id, updated);
    return send(res, 200, updated);
  }

  if (req.method === 'DELETE') {
    findTodo(id);
    todos.delete(id);
    return send(res, 204);
  }

  throw new HttpError(405, 'method not allowed');
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'internal server error';
      if (status === 500) {
        console.error(err);
      }
      send(res, status, { error: message });
    }
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => {
    console.log(`todo API listening on port ${port}`);
  });
}
