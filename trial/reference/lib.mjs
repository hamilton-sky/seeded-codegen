import http from 'node:http';
import { randomUUID } from 'node:crypto';
export const id = () => randomUUID();
export class E extends Error { constructor(s, m) { super(m); this.s = s; } }
export const str = (v) => typeof v === 'string' && v.trim() !== '';
export function serve(routes) {
  http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let raw = ''; for await (const c of req) raw += c;
    const send = (s, b) => { res.writeHead(s, b === undefined ? {} : { 'content-type': 'application/json' }); res.end(b === undefined ? undefined : JSON.stringify(b)); };
    try {
      let body = {}; if (raw) { try { body = JSON.parse(raw); } catch { throw new E(400, 'bad json'); } }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new E(400, 'body must be an object');
      for (const [m, pat, fn] of routes) {
        if (m !== req.method) continue;
        const mm = u.pathname.match(new RegExp('^' + pat.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'));
        if (mm) { const [s, b] = await fn({ p: mm.groups || {}, q: u.searchParams, body }); return send(s, b); }
      }
      send(404, { error: 'not found' });
    } catch (e) { send(e.s || 500, { error: e.message }); }
  }).listen(process.env.PORT);
}
export const get = (m, k) => { const v = m.get(k); if (!v) throw new E(404, 'not found'); return v; };
