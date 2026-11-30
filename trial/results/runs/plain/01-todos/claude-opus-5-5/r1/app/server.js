import http from 'node:http';
import { randomUUID } from 'node:crypto';

const todos = new Map();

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
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
}

function validateTitle(title) {
  if (title === undefined) throw new HttpError(400, 'title is required');
  if (typeof title !== 'string') throw new HttpError(400, 'title must be a string');
  if (title.trim() === '') throw new HttpError(400, 'title must not be blank');
}

function validateCompleted(completed) {
  if (completed === undefined) throw new HttpError(400, 'completed is required');
  if (typeof completed !== 'boolean') throw new HttpError(400, 'completed must be a boolean');
}

function getTodo(id) {
  const todo = todos.get(id);
  if (!todo) throw new HttpError(404, 'Todo not found');
  return todo;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  const method = req.method;

  if (parts[0] !== 'todos' || parts.length > 2) {
    throw new HttpError(404, 'Not found');
  }

  if (parts.length === 1) {
    if (method === 'GET') return send(res, 200, [...todos.values()]);
    if (method === 'POST') {
      const body = await readJson(req);
      requireObject(body);
      validateTitle(body.title);
      const todo = { id: randomUUID(), title: body.title, completed: false };
      todos.set(todo.id, todo);
      return send(res, 201, todo);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  const id = decodeURIComponent(parts[1]);

  if (method === 'GET') return send(res, 200, getTodo(id));
  if (method === 'PUT') {
    const todo = getTodo(id);
    const body = await readJson(req);
    requireObject(body);
    validateTitle(body.title);
    validateCompleted(body.completed);
    todo.title = body.title;
    todo.completed = body.completed;
    return send(res, 200, todo);
  }
  if (method === 'DELETE') {
    getTodo(id);
    todos.delete(id);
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
  console.log(`Todo API listening on port ${port}`);
});
