import { serve, id, E, str, get } from '../lib.mjs';
const db = new Map();
const int = (q, k, d) => { if (!q.has(k)) return d; const v = q.get(k); if (!/^\d+$/.test(v)) throw new E(400, k); return Number(v); };
serve([
  ['POST', '/contacts', ({ body }) => { if (!str(body.name)) throw new E(400, 'name'); if (typeof body.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw new E(400, 'email'); if (body.phone !== undefined && typeof body.phone !== 'string') throw new E(400, 'phone');
    const c = { id: id(), name: body.name, email: body.email, ...(body.phone !== undefined && { phone: body.phone }) }; db.set(c.id, c); return [201, c]; }],
  ['GET', '/contacts', ({ q }) => { const limit = int(q, 'limit', 20), offset = int(q, 'offset', 0); if (limit > 100) throw new E(400, 'limit');
    const all = [...db.values()].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())); return [200, { items: all.slice(offset, offset + limit), total: all.length }]; }],
  ['GET', '/contacts/:id', ({ p }) => [200, get(db, p.id)]],
  ['DELETE', '/contacts/:id', ({ p }) => { get(db, p.id); db.delete(p.id); return [204]; }],
]);
