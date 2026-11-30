import { serve, id, E, str, get } from '../lib.mjs';
const authors = new Map(), posts = new Map();
const byAuthor = (aid) => [...posts.values()].filter(p => p.authorId === aid);
serve([
  ['POST', '/authors', ({ body }) => { if (!str(body.name)) throw new E(400, 'name'); const a = { id: id(), name: body.name }; authors.set(a.id, a); return [201, a]; }],
  ['GET', '/authors', () => [200, [...authors.values()]]],
  ['GET', '/authors/:id', ({ p }) => [200, get(authors, p.id)]],
  ['GET', '/authors/:id/posts', ({ p }) => { get(authors, p.id); return [200, byAuthor(p.id)]; }],
  ['DELETE', '/authors/:id', ({ p }) => { get(authors, p.id); if (byAuthor(p.id).length) throw new E(409, 'has posts'); authors.delete(p.id); return [204]; }],
  ['POST', '/posts', ({ body }) => { if (!str(body.title) || !str(body.body)) throw new E(400, 'title/body'); if (typeof body.authorId !== 'string' || !authors.has(body.authorId)) throw new E(400, 'authorId');
    if (body.published !== undefined && typeof body.published !== 'boolean') throw new E(400, 'published');
    const x = { id: id(), authorId: body.authorId, title: body.title, body: body.body, published: body.published ?? false }; posts.set(x.id, x); return [201, x]; }],
  ['GET', '/posts', ({ q }) => [200, [...posts.values()].filter(x => !q.has('published') || String(x.published) === q.get('published'))]],
  ['GET', '/posts/:id', ({ p }) => [200, get(posts, p.id)]],
  ['PATCH', '/posts/:id', ({ p, body }) => { const x = get(posts, p.id);
    for (const k of ['title', 'body']) if (k in body && !str(body[k])) throw new E(400, k);
    if ('published' in body && typeof body.published !== 'boolean') throw new E(400, 'published');
    if ('authorId' in body && !authors.has(body.authorId)) throw new E(400, 'authorId');
    for (const k of ['title', 'body', 'published', 'authorId']) if (k in body) x[k] = body[k]; return [200, x]; }],
  ['DELETE', '/posts/:id', ({ p }) => { get(posts, p.id); posts.delete(p.id); return [204]; }],
]);
