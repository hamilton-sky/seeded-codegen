'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createStore() {
  return {
    authors: new Map(), // id -> { id, name }
    posts: new Map(), // id -> { id, authorId, title, body, published }
  };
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

function readBodyText(req) {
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
      if (!tooLarge) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function readJsonObject(req) {
  const text = await readBodyText(req);
  if (text.trim() === '') {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  return parsed;
}

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${field} is required and must be a non-empty string`);
  }
  return value;
}

function requireBoolean(value, field) {
  if (typeof value !== 'boolean') {
    throw new HttpError(400, `${field} must be a boolean`);
  }
  return value;
}

function parsePublishedFilter(searchParams) {
  if (!searchParams.has('published')) return null;
  const raw = searchParams.get('published');
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new HttpError(400, 'published must be "true" or "false"');
}

function applyPublishedFilter(posts, filter) {
  if (filter === null) return posts;
  return posts.filter((post) => post.published === filter);
}

function createApp(store = createStore()) {
  // Each route: method -> handler. Path segments are matched by shape.
  function matchRoute(segments) {
    if (segments[0] === 'authors') {
      if (segments.length === 1) return { name: 'authors' };
      if (segments.length === 2) return { name: 'author', id: segments[1] };
      if (segments.length === 3 && segments[2] === 'posts') {
        return { name: 'author-posts', id: segments[1] };
      }
    }
    if (segments[0] === 'posts') {
      if (segments.length === 1) return { name: 'posts' };
      if (segments.length === 2) return { name: 'post', id: segments[1] };
    }
    return null;
  }

  const handlers = {
    authors: {
      async POST(req, res) {
        const body = await readJsonObject(req);
        const name = requireNonEmptyString(body.name, 'name');
        const author = { id: randomUUID(), name };
        store.authors.set(author.id, author);
        sendJson(res, 201, author);
      },
      async GET(req, res) {
        sendJson(res, 200, [...store.authors.values()]);
      },
    },
    author: {
      async GET(req, res, { id }) {
        const author = store.authors.get(id);
        if (!author) throw new HttpError(404, 'author not found');
        sendJson(res, 200, author);
      },
      async DELETE(req, res, { id }) {
        if (!store.authors.has(id)) throw new HttpError(404, 'author not found');
        const hasPosts = [...store.posts.values()].some((p) => p.authorId === id);
        if (hasPosts) throw new HttpError(409, 'author still has posts');
        store.authors.delete(id);
        sendNoContent(res);
      },
    },
    'author-posts': {
      async GET(req, res, { id }, url) {
        if (!store.authors.has(id)) throw new HttpError(404, 'author not found');
        const filter = parsePublishedFilter(url.searchParams);
        const posts = [...store.posts.values()].filter((p) => p.authorId === id);
        sendJson(res, 200, applyPublishedFilter(posts, filter));
      },
    },
    posts: {
      async POST(req, res) {
        const body = await readJsonObject(req);
        const authorId = requireNonEmptyString(body.authorId, 'authorId');
        const title = requireNonEmptyString(body.title, 'title');
        const text = requireNonEmptyString(body.body, 'body');
        const published =
          body.published === undefined ? false : requireBoolean(body.published, 'published');
        if (!store.authors.has(authorId)) {
          throw new HttpError(400, 'authorId does not refer to an existing author');
        }
        const post = { id: randomUUID(), authorId, title, body: text, published };
        store.posts.set(post.id, post);
        sendJson(res, 201, post);
      },
      async GET(req, res, _params, url) {
        const filter = parsePublishedFilter(url.searchParams);
        sendJson(res, 200, applyPublishedFilter([...store.posts.values()], filter));
      },
    },
    post: {
      async GET(req, res, { id }) {
        const post = store.posts.get(id);
        if (!post) throw new HttpError(404, 'post not found');
        sendJson(res, 200, post);
      },
      async PATCH(req, res, { id }) {
        const existing = store.posts.get(id);
        if (!existing) throw new HttpError(404, 'post not found');
        const body = await readJsonObject(req);

        // Validate every supplied field before changing anything.
        const updates = {};
        if (body.title !== undefined) {
          updates.title = requireNonEmptyString(body.title, 'title');
        }
        if (body.body !== undefined) {
          updates.body = requireNonEmptyString(body.body, 'body');
        }
        if (body.published !== undefined) {
          updates.published = requireBoolean(body.published, 'published');
        }
        if (body.authorId !== undefined) {
          const authorId = requireNonEmptyString(body.authorId, 'authorId');
          if (!store.authors.has(authorId)) {
            throw new HttpError(400, 'authorId does not refer to an existing author');
          }
          updates.authorId = authorId;
        }

        const updated = { ...existing, ...updates };
        store.posts.set(id, updated);
        sendJson(res, 200, updated);
      },
      async DELETE(req, res, { id }) {
        if (!store.posts.has(id)) throw new HttpError(404, 'post not found');
        store.posts.delete(id);
        sendNoContent(res);
      },
    },
  };

  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const segments = url.pathname.split('/').filter(Boolean);
      const route = matchRoute(segments);
      if (!route) throw new HttpError(404, 'not found');

      const methods = handlers[route.name];
      const handler = methods[req.method];
      if (!handler) {
        res.setHeader('Allow', Object.keys(methods).sort().join(', '));
        throw new HttpError(405, 'method not allowed');
      }
      await handler(req, res, { id: route.id }, url);
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message });
      } else {
        console.error(err);
        sendJson(res, 500, { error: 'internal server error' });
      }
    }
  };
}

function createServer(store) {
  return http.createServer(createApp(store));
}

module.exports = { createApp, createServer, createStore };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, () => {
    console.log(`blog API listening on port ${port}`);
  });
}
