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
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return parsed;
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function getAuthorOr404(id) {
  const a = authors.get(id);
  if (!a) throw new HttpError(404, 'Author not found');
  return a;
}

function getPostOr404(id) {
  const p = posts.get(id);
  if (!p) throw new HttpError(404, 'Post not found');
  return p;
}

function authorPosts(authorId) {
  return [...posts.values()].filter((p) => p.authorId === authorId);
}

// ---- Handlers ----

async function createAuthor(req, res) {
  const body = await readJson(req);
  if (!isNonEmptyString(body.name)) throw new HttpError(400, 'name is required and must be a non-empty string');
  const author = { id: randomUUID(), name: body.name };
  authors.set(author.id, author);
  send(res, 201, author);
}

function listAuthors(req, res) {
  send(res, 200, [...authors.values()]);
}

function getAuthor(req, res, { id }) {
  send(res, 200, getAuthorOr404(id));
}

function deleteAuthor(req, res, { id }) {
  getAuthorOr404(id);
  if (authorPosts(id).length > 0) throw new HttpError(409, 'Author still has posts');
  authors.delete(id);
  send(res, 204);
}

function listAuthorPosts(req, res, { id }) {
  getAuthorOr404(id);
  send(res, 200, authorPosts(id));
}

async function createPost(req, res) {
  const body = await readJson(req);
  if (!isNonEmptyString(body.authorId)) throw new HttpError(400, 'authorId is required and must be a non-empty string');
  if (!authors.has(body.authorId)) throw new HttpError(400, 'authorId does not refer to an existing author');
  if (!isNonEmptyString(body.title)) throw new HttpError(400, 'title is required and must be a non-empty string');
  if (!isNonEmptyString(body.body)) throw new HttpError(400, 'body is required and must be a non-empty string');
  if (body.published !== undefined && typeof body.published !== 'boolean') {
    throw new HttpError(400, 'published must be a boolean');
  }
  const post = {
    id: randomUUID(),
    authorId: body.authorId,
    title: body.title,
    body: body.body,
    published: body.published ?? false,
  };
  posts.set(post.id, post);
  send(res, 201, post);
}

function listPosts(req, res, params, query) {
  let result = [...posts.values()];
  if (query.has('published')) {
    const v = query.get('published');
    if (v !== 'true' && v !== 'false') throw new HttpError(400, 'published must be "true" or "false"');
    const want = v === 'true';
    result = result.filter((p) => p.published === want);
  }
  send(res, 200, result);
}

function getPost(req, res, { id }) {
  send(res, 200, getPostOr404(id));
}

async function patchPost(req, res, { id }) {
  const post = getPostOr404(id);
  const body = await readJson(req);
  const updates = {};
  if ('id' in body && body.id !== post.id) throw new HttpError(400, 'id cannot be changed');
  if ('authorId' in body) {
    if (!isNonEmptyString(body.authorId)) throw new HttpError(400, 'authorId must be a non-empty string');
    if (!authors.has(body.authorId)) throw new HttpError(400, 'authorId does not refer to an existing author');
    updates.authorId = body.authorId;
  }
  if ('title' in body) {
    if (!isNonEmptyString(body.title)) throw new HttpError(400, 'title must be a non-empty string');
    updates.title = body.title;
  }
  if ('body' in body) {
    if (!isNonEmptyString(body.body)) throw new HttpError(400, 'body must be a non-empty string');
    updates.body = body.body;
  }
  if ('published' in body) {
    if (typeof body.published !== 'boolean') throw new HttpError(400, 'published must be a boolean');
    updates.published = body.published;
  }
  Object.assign(post, updates);
  send(res, 200, post);
}

function deletePost(req, res, { id }) {
  getPostOr404(id);
  posts.delete(id);
  send(res, 204);
}

// ---- Routing ----

const routes = [
  ['POST', /^\/authors$/, createAuthor],
  ['GET', /^\/authors$/, listAuthors],
  ['GET', /^\/authors\/([^/]+)$/, getAuthor],
  ['DELETE', /^\/authors\/([^/]+)$/, deleteAuthor],
  ['GET', /^\/authors\/([^/]+)\/posts$/, listAuthorPosts],
  ['POST', /^\/posts$/, createPost],
  ['GET', /^\/posts$/, listPosts],
  ['GET', /^\/posts\/([^/]+)$/, getPost],
  ['PATCH', /^\/posts\/([^/]+)$/, patchPost],
  ['DELETE', /^\/posts\/([^/]+)$/, deletePost],
];

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    let pathMatched = false;
    for (const [method, pattern, handler] of routes) {
      const m = pattern.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (method !== req.method) continue;
      const params = m[1] !== undefined ? { id: decodeURIComponent(m[1]) } : {};
      await handler(req, res, params, url.searchParams);
      return;
    }
    if (pathMatched) throw new HttpError(405, 'Method not allowed');
    throw new HttpError(404, 'Not found');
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
  console.log(`Blog API listening on port ${port}`);
});
