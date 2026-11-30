// Starts an implementation with `npm start` on a free port and gives tests a tiny JSON client.
import { spawn } from 'node:child_process';
import net from 'node:net';

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

export async function startApp(dir) {
  const port = await freePort();
  const proc = spawn('npm', ['start', '--silent'], { cwd: dir, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = ''; proc.stdout.on('data', d => log += d); proc.stderr.on('data', d => log += d);
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error('app exited early:\n' + log);
    try { await fetch(base + '/'); break; } catch { await new Promise(r => setTimeout(r, 200)); }
  }
  if (Date.now() >= deadline) throw new Error('app did not start in 60s:\n' + log);
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json };
  };
  const stop = () => { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} };
  return { call, stop };
}

export const APP_DIR = process.env.APP_DIR;
if (!APP_DIR) throw new Error('set APP_DIR to the implementation folder');
