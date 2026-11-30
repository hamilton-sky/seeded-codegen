import http from 'node:http';
import { randomUUID } from 'node:crypto';

const MAX_BODY_BYTES = 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// In-memory storage. Maps preserve insertion order, so lists come back in creation order.
export function createStore() {
  return {
    authors: new Map(), // id -> { id, name }
    posts: new Map(), // id -> { id, authorId, title, body, published }
  };
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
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
    req.on('error', reject);
    req.on('end', () => {
      if (tooLarge) return;
      const text = Buffer.concat(chunks).toString('utf8');
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        reject(new HttpError(400, 'request body must be valid JSON'));
        return;
      }
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        reject(new HttpError(400, 'request body must be a JSON object'));
        return;
      }
      resolve(data);
    });
  });
}

function requireAuthor(store, id) {
  const author = store.authors.get(id);
  if (!author) throw new HttpError(404, 'author not found');
  return author;
}

function requirePost(store, id) {
  const post = store.posts.get(id);
  if (!post) throw new HttpError(404, 'post not found');
  return post;
}

export function createHandlers(store) {
  // ---- Authors ----

  function createAuthor(body) {
    if (!isNonEmptyString(body.name)) {
      throw new HttpError(400, 'name is required and must be a non-empty string');
    }
    const author = { id: randomUUID(), name: body.name };
    store.authors.set(author.id, author);
    return { status: 201, body: author };
  }

  function listAuthors() {
    return { status: 200, body: [...store.authors.values()] };
  }

  function getAuthor(id) {
    return { status: 200, body: requireAuthor(store, id) };
  }

  function deleteAuthor(id) {
    requireAuthor(store, id);
    for (const post of store.posts.values()) {
      if (post.authorId === id) {
        throw new HttpError(409, 'author still has posts and cannot be deleted');
      }
    }
    store.authors.delete(id);
    return { status: 204 };
  }

  function listAuthorPosts(id) {
    requireAuthor(store, id);
    const posts = [...store.posts.values()].filter((p) => p.authorId === id);
    return { status: 200, body: posts };
  }

  // ---- Posts ----

  function parsePublishedFilter(value) {
    if (value === null) return undefined;
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new HttpError(400, 'published must be "true" or "false"');
  }

  function listPosts(publishedFilter) {
    let posts = [...store.posts.values()];
    if (publishedFilter !== undefined) {
      posts = posts.filter((p) => p.published === publishedFilter);
    }
    return { status: 200, body: posts };
  }

  function createPost(body) {
    const { authorId, title, body: text, published = false } = body;
    if (!isNonEmptyString(authorId)) {
      throw new HttpError(400, 'authorId is required and must be a non-empty string');
    }
    if (!isNonEmptyString(title)) {
      throw new HttpError(400, 'title is required and must be a non-empty string');
    }
    if (!isNonEmptyString(text)) {
      throw new HttpError(400, 'body is required and must be a non-empty string');
    }
    if (typeof published !== 'boolean') {
      throw new HttpError(400, 'published must be a boolean');
    }
    if (!store.authors.has(authorId)) {
      throw new HttpError(400, 'authorId does not refer to an existing author');
    }
    const post = { id: randomUUID(), authorId, title, body: text, published };
    store.posts.set(post.id, post);
    return { status: 201, body: post };
  }

  function getPost(id) {
    return { status: 200, body: requirePost(store, id) };
  }

  function updatePost(id, body) {
    const post = requirePost(store, id);
    const updates = {};

    if (body.authorId !== undefined) {
      if (!isNonEmptyString(body.authorId)) {
        throw new HttpError(400, 'authorId must be a non-empty string');
      }
      if (!store.authors.has(body.authorId)) {
        throw new HttpError(400, 'authorId does not refer to an existing author');
      }
      updates.authorId = body.authorId;
    }
    if (body.title !== undefined) {
      if (!isNonEmptyString(body.title)) {
        throw new HttpError(400, 'title must be a non-empty string');
      }
      updates.title = body.title;
    }
    if (body.body !== undefined) {
      if (!isNonEmptyString(body.body)) {
        throw new HttpError(400, 'body must be a non-empty string');
      }
      updates.body = body.body;
    }
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        throw new HttpError(400, 'published must be a boolean');
      }
      updates.published = body.published;
    }

    Object.assign(post, updates);
    return { status: 200, body: post };
  }

  function deletePost(id) {
    requirePost(store, id);
    store.posts.delete(id);
    return { status: 204 };
  }

  return {
    createAuthor,
    listAuthors,
    getAuthor,
    deleteAuthor,
    listAuthorPosts,
    listPosts,
    parsePublishedFilter,
    createPost,
    getPost,
    updatePost,
    deletePost,
  };
}

// Route table: each entry matches a path pattern and maps HTTP methods to handlers.
function buildRoutes(handlers) {
  return [
    {
      pattern: ['authors'],
      methods: {
        GET: async () => handlers.listAuthors(),
        POST: async (params, body) => handlers.createAuthor(body),
      },
    },
    {
      pattern: ['authors', ':id'],
      methods: {
        GET: async (params) => handlers.getAuthor(params.id),
        DELETE: async (params) => handlers.deleteAuthor(params.id),
      },
    },
    {
      pattern: ['authors', ':id', 'posts'],
      methods: {
        GET: async (params) => handlers.listAuthorPosts(params.id),
      },
    },
    {
      pattern: ['posts'],
      methods: {
        GET: async (params, body, query) =>
          handlers.listPosts(handlers.parsePublishedFilter(query.get('published'))),
        POST: async (params, body) => handlers.createPost(body),
      },
    },
    {
      pattern: ['posts', ':id'],
      methods: {
        GET: async (params) => handlers.getPost(params.id),
        PATCH: async (params, body) => handlers.updatePost(params.id, body),
        DELETE: async (params) => handlers.deletePost(params.id),
      },
    },
  ];
}

function matchRoute(routes, segments) {
  for (const route of routes) {
    if (route.pattern.length !== segments.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segments.length; i++) {
      const part = route.pattern[i];
      if (part.startsWith(':')) {
        params[part.slice(1)] = segments[i];
      } else if (part !== segments[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route, params };
  }
  return null;
}

export function createApp() {
  const store = createStore();
  const handlers = createHandlers(store);
  const routes = buildRoutes(handlers);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const segments = url.pathname.split('/').filter(Boolean);
      const matched = matchRoute(routes, segments);

      if (!matched) {
        throw new HttpError(404, 'route not found');
      }

      const handler = matched.route.methods[req.method];
      if (!handler) {
        res.setHeader('Allow', Object.keys(matched.route.methods).join(', '));
        throw new HttpError(405, 'method not allowed');
      }

      // Only read a body for methods that take one; drain nothing for GET/DELETE.
      const body = req.method === 'POST' || req.method === 'PATCH'
        ? await readJsonBody(req)
        : {};

      const result = await handler(matched.params, body, url.searchParams);

      if (result.status === 204) {
        sendNoContent(res);
      } else {
        sendJson(res, result.status, result.body);
      }
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      } else {
        console.error(err);
        if (!res.headersSent) sendJson(res, 500, { error: 'internal server error' });
      }
    }
  });
}
