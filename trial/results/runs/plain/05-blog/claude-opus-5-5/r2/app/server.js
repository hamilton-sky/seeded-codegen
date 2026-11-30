import http from 'node:http';
import { randomUUID } from 'node:crypto';

const authors = new Map();
const posts = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, data) {
  if (status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw new HttpError(400, 'Request body must be a JSON object');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return parsed;
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

function requireString(body, field) {
  if (!isNonEmptyString(body[field])) {
    throw new HttpError(400, `'${field}' is required and must be a non-empty string`);
  }
  return body[field];
}

function getAuthor(id) {
  const a = authors.get(id);
  if (!a) throw new HttpError(404, 'Author not found');
  return a;
}

function getPost(id) {
  const p = posts.get(id);
  if (!p) throw new HttpError(404, 'Post not found');
  return p;
}

function postsByAuthor(authorId) {
  return [...posts.values()].filter((p) => p.authorId === authorId);
}

// Route table: [method, pattern segments, handler]
const routes = [
  ['POST', ['authors'], async (req) => {
    const body = await readJson(req);
    const author = { id: randomUUID(), name: requireString(body, 'name') };
    authors.set(author.id, author);
    return [201, author];
  }],
  ['GET', ['authors'], () => [200, [...authors.values()]]],
  ['GET', ['authors', ':id'], (req, p) => [200, getAuthor(p.id)]],
  ['DELETE', ['authors', ':id'], (req, p) => {
    getAuthor(p.id);
    if (postsByAuthor(p.id).length > 0) {
      throw new HttpError(409, 'Author still has posts');
    }
    authors.delete(p.id);
    return [204];
  }],
  ['GET', ['authors', ':id', 'posts'], (req, p) => {
    getAuthor(p.id);
    return [200, postsByAuthor(p.id)];
  }],

  ['POST', ['posts'], async (req) => {
    const body = await readJson(req);
    const authorId = requireString(body, 'authorId');
    const title = requireString(body, 'title');
    const postBody = requireString(body, 'body');
    let published = false;
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') throw new HttpError(400, "'published' must be a boolean");
      published = body.published;
    }
    if (!authors.has(authorId)) throw new HttpError(400, 'Author does not exist');
    const post = { id: randomUUID(), authorId, title, body: postBody, published };
    posts.set(post.id, post);
    return [201, post];
  }],
  ['GET', ['posts'], (req, p, query) => {
    let list = [...posts.values()];
    if (query.has('published')) {
      const v = query.get('published');
      if (v === 'true') list = list.filter((x) => x.published);
      else if (v === 'false') list = list.filter((x) => !x.published);
      else throw new HttpError(400, "'published' query must be 'true' or 'false'");
    }
    return [200, list];
  }],
  ['GET', ['posts', ':id'], (req, p) => [200, getPost(p.id)]],
  ['PATCH', ['posts', ':id'], async (req, p) => {
    const post = getPost(p.id);
    const body = await readJson(req);
    if ('id' in body && body.id !== post.id) throw new HttpError(400, "'id' cannot be changed");
    const updates = {};
    for (const field of ['title', 'body']) {
      if (field in body) updates[field] = requireString(body, field);
    }
    if ('authorId' in body) {
      const authorId = requireString(body, 'authorId');
      if (!authors.has(authorId)) throw new HttpError(400, 'Author does not exist');
      updates.authorId = authorId;
    }
    if ('published' in body) {
      if (typeof body.published !== 'boolean') throw new HttpError(400, "'published' must be a boolean");
      updates.published = body.published;
    }
    Object.assign(post, updates);
    return [200, post];
  }],
  ['DELETE', ['posts', ':id'], (req, p) => {
    getPost(p.id);
    posts.delete(p.id);
    return [204];
  }],
];

function match(pattern, segments) {
  if (pattern.length !== segments.length) return null;
  const params = {};
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i].startsWith(':')) params[pattern[i].slice(1)] = segments[i];
    else if (pattern[i] !== segments[i]) return null;
  }
  return params;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let segments;
    try {
      segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new HttpError(400, 'Malformed URL');
    }
    let pathMatched = false;
    for (const [method, pattern, handler] of routes) {
      const params = match(pattern, segments);
      if (!params) continue;
      pathMatched = true;
      if (method !== req.method) continue;
      const [status, data] = await handler(req, params, url.searchParams);
      return send(res, status, data);
    }
    if (pathMatched) throw new HttpError(405, 'Method not allowed');
    throw new HttpError(404, 'Not found');
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    return send(res, 500, { error: 'Internal server error' });
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Blog API listening on port ${port}`);
});
