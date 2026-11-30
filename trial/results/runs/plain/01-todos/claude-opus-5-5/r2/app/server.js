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
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw new HttpError(400, 'Request body is required');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
}

function validateTitle(title) {
  if (typeof title !== 'string') throw new HttpError(400, 'title is required and must be a string');
  if (title.trim() === '') throw new HttpError(400, 'title must not be blank');
}

function getTodo(id) {
  const todo = todos.get(id);
  if (!todo) throw new HttpError(404, 'Todo not found');
  return todo;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] !== 'todos' || parts.length > 2) throw new HttpError(404, 'Not found');

  if (parts.length === 1) {
    if (req.method === 'GET') return send(res, 200, [...todos.values()]);
    if (req.method === 'POST') {
      const body = await readJson(req);
      requireObject(body);
      validateTitle(body.title);
      if (body.completed !== undefined && typeof body.completed !== 'boolean') {
        throw new HttpError(400, 'completed must be a boolean');
      }
      const todo = { id: randomUUID(), title: body.title, completed: body.completed ?? false };
      todos.set(todo.id, todo);
      return send(res, 201, todo);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  let id;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    throw new HttpError(404, 'Todo not found');
  }

  if (req.method === 'GET') return send(res, 200, getTodo(id));
  if (req.method === 'PUT') {
    const todo = getTodo(id);
    const body = await readJson(req);
    requireObject(body);
    validateTitle(body.title);
    if (typeof body.completed !== 'boolean') {
      throw new HttpError(400, 'completed is required and must be a boolean');
    }
    todo.title = body.title;
    todo.completed = body.completed;
    return send(res, 200, todo);
  }
  if (req.method === 'DELETE') {
    getTodo(id);
    todos.delete(id);
    return send(res, 204);
  }
  throw new HttpError(405, 'Method not allowed');
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'Internal server error' });
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Todo API listening on port ${port}`);
});
