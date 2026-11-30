import { serve, id, E, str, get } from '../lib.mjs';
const db = new Map();
const qty = (v) => Number.isInteger(v) && v >= 0;
serve([
  ['POST', '/items', ({ body }) => { if (!str(body.sku) || !str(body.name)) throw new E(400, 'sku/name'); const quantity = body.quantity ?? 0; if (!qty(quantity)) throw new E(400, 'quantity');
    if ([...db.values()].some(x => x.sku === body.sku)) throw new E(409, 'sku'); const it = { id: id(), sku: body.sku, name: body.name, quantity }; db.set(it.id, it); return [201, it]; }],
  ['GET', '/items', () => [200, [...db.values()]]],
  ['GET', '/items/:id', ({ p }) => [200, get(db, p.id)]],
  ['PATCH', '/items/:id', ({ p, body }) => { const it = get(db, p.id); if ('sku' in body) throw new E(400, 'sku'); if ('name' in body && !str(body.name)) throw new E(400, 'name'); if ('quantity' in body && !qty(body.quantity)) throw new E(400, 'quantity');
    if ('name' in body) it.name = body.name; if ('quantity' in body) it.quantity = body.quantity; return [200, it]; }],
  ['POST', '/items/:id/adjust', ({ p, body }) => { const it = get(db, p.id); if (!Number.isInteger(body.delta)) throw new E(400, 'delta'); if (it.quantity + body.delta < 0) throw new E(409, 'insufficient'); it.quantity += body.delta; return [200, it]; }],
  ['DELETE', '/items/:id', ({ p }) => { get(db, p.id); db.delete(p.id); return [204]; }],
]);
