'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

// In-memory store. Ids are server-generated strings.
const todos = new Map();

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

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(400, 'Request body too large'));
        req.resume(); // drain the rest so the response can be sent
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size <= MAX_BODY_BYTES) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function readJsonObject(req) {
  const raw = await readBody(req);
  if (raw.trim() === '') {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return parsed;
}

function validateTitle(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'title is required and must be a string');
  }
  const title = value.trim();
  if (title === '') {
    throw new HttpError(400, 'title must not be blank');
  }
  return title;
}

function validateCompleted(value) {
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'completed is required and must be a boolean');
  }
  return value;
}

function toPublic(todo) {
  return { id: todo.id, title: todo.title, completed: todo.completed };
}

function findTodoOr404(id) {
  const todo = todos.get(id);
  if (!todo) throw new HttpError(404, 'Todo not found');
  return todo;
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const segments = url.pathname.split('/').filter(Boolean);

  if (segments[0] !== 'todos' || segments.length > 2) {
    throw new HttpError(404, 'Not found');
  }

  const id = segments[1];

  if (id === undefined) {
    if (req.method === 'GET') {
      return sendJson(res, 200, [...todos.values()].map(toPublic));
    }
    if (req.method === 'POST') {
      const body = await readJsonObject(req);
      const title = validateTitle(body.title);
      const todo = { id: randomUUID(), title, completed: false };
      todos.set(todo.id, todo);
      return sendJson(res, 201, toPublic(todo));
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (req.method === 'GET') {
    return sendJson(res, 200, toPublic(findTodoOr404(id)));
  }

  if (req.method === 'PUT') {
    const todo = findTodoOr404(id);
    const body = await readJsonObject(req);
    const title = validateTitle(body.title);
    const completed = validateCompleted(body.completed);
    todo.title = title;
    todo.completed = completed;
    return sendJson(res, 200, toPublic(todo));
  }

  if (req.method === 'DELETE') {
    findTodoOr404(id);
    todos.delete(id);
    res.writeHead(204);
    return res.end();
  }

  throw new HttpError(405, 'Method not allowed');
}

const server = http.createServer(async (req, res) => {
  try {
    await handleRequest(req, res);
  } catch (err) {
    if (err instanceof HttpError) {
      if (!res.headersSent) sendError(res, err.status, err.message);
      else res.end();
      return;
    }
    console.error(err);
    if (!res.headersSent) sendError(res, 500, 'Internal server error');
    else res.end();
  }
});

const port = Number(process.env.PORT) || 3000;

if (require.main === module) {
  server.listen(port, () => {
    console.log('Todo API listening on port ' + port);
  });
}

module.exports = { server };
