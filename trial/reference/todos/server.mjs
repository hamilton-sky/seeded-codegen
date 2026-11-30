import { serve, id, E, str, get } from '../lib.mjs';
const db = new Map();
serve([
  ['POST', '/todos', ({ body }) => { if (!str(body.title)) throw new E(400, 'title'); const t = { id: id(), title: body.title, completed: false }; db.set(t.id, t); return [201, t]; }],
  ['GET', '/todos', () => [200, [...db.values()]]],
  ['GET', '/todos/:id', ({ p }) => [200, get(db, p.id)]],
  ['PUT', '/todos/:id', ({ p, body }) => { const t = get(db, p.id); if (!str(body.title) || typeof body.completed !== 'boolean') throw new E(400, 'bad'); Object.assign(t, { title: body.title, completed: body.completed }); return [200, t]; }],
  ['DELETE', '/todos/:id', ({ p }) => { get(db, p.id); db.delete(p.id); return [204]; }],
]);
