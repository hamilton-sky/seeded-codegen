import { serve, id, E, str, get } from '../lib.mjs';
const db = new Map();
const check = (b, partial) => {
  for (const k of ['title', 'author', 'isbn']) if ((!partial || k in b) && !str(b[k])) throw new E(400, k);
  if ((!partial || 'price' in b) && !(typeof b.price === 'number' && Number.isFinite(b.price) && b.price >= 0)) throw new E(400, 'price');
};
const dup = (isbn, self) => [...db.values()].some(x => x.isbn === isbn && x.id !== self);
serve([
  ['POST', '/books', ({ body }) => { check(body); if (dup(body.isbn)) throw new E(409, 'isbn'); const b = { id: id(), title: body.title, author: body.author, isbn: body.isbn, price: body.price }; db.set(b.id, b); return [201, b]; }],
  ['GET', '/books', ({ q }) => [200, [...db.values()].filter(b => !q.has('author') || b.author === q.get('author'))]],
  ['GET', '/books/:id', ({ p }) => [200, get(db, p.id)]],
  ['PATCH', '/books/:id', ({ p, body }) => { const b = get(db, p.id); check(body, true); if ('isbn' in body && dup(body.isbn, b.id)) throw new E(409, 'isbn'); for (const k of ['title', 'author', 'isbn', 'price']) if (k in body) b[k] = body[k]; return [200, b]; }],
  ['DELETE', '/books/:id', ({ p }) => { get(db, p.id); db.delete(p.id); return [204]; }],
]);
