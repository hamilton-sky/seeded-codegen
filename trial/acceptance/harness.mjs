// Starts an implementation with `npm start` on a free port and gives tests a tiny JSON client.
import { spawn } from 'node:child_process';
import net from 'node:net';

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

// How long the app gets to answer. Only the harness's own tests set TRIAL_HARNESS_START_MS, to wait less.
const START_MS = Number(process.env.TRIAL_HARNESS_START_MS) || 60000;

/**
 * What GET <readyPath> answered, without following a redirect: null when 2xx, else what came back. A request that
 * got no answer before the deadline (at least 1 s) returns `cut` instead, so an earlier answer is not lost to it.
 */
async function probe(base, readyPath, deadline, cut) {
  let r;
  try {
    r = await fetch(base + readyPath, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())) });
  } catch (e) {
    if (e.name === 'TimeoutError') return cut;
    return e.cause?.message ?? e.message;
  }
  await r.body?.cancel();
  if (r.status >= 200 && r.status < 300) return null;
  const location = r.headers.get('location');
  if (r.status >= 300 && r.status < 400) {
    if (location === null) return `${r.status} with no Location`;
    const to = new URL(location, base + readyPath);
    if (to.origin === base && to.pathname + to.search === readyPath) return `redirect loop (${r.status} to ${location})`;
    return `${r.status} to ${location}`;
  }
  return `answered ${r.status}`;
}

/**
 * Starts the app in dir; it counts as started once GET <readyPath> (its first resource list) answers 2xx.
 * `env` (optional) is extra environment for the app: an object, or a function of the port it will listen on.
 */
export async function startApp(dir, readyPath, env = {}) {
  if (typeof readyPath !== 'string' || !readyPath.startsWith('/')) throw new Error(`startApp(dir, readyPath): readyPath must be a path starting with /, got ${JSON.stringify(readyPath)}`);
  const port = await freePort();
  const proc = spawn('npm', ['start', '--silent'], { cwd: dir, env: { ...process.env, PORT: String(port), ...(typeof env === 'function' ? env(port) : env) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = ''; proc.stdout.on('data', d => log += d); proc.stderr.on('data', d => log += d);
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + START_MS;
  let last = 'no answer within the wait';
  for (;;) {
    if (proc.exitCode !== null) throw new Error('app exited early:\n' + log);
    last = await probe(base, readyPath, deadline, last);
    if (last === null) break;
    if (Date.now() >= deadline) {
      try { process.kill(-proc.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') log += `\n(the app could not be stopped: ${e.message})`; }
      throw new Error(`app did not start in ${Math.round(START_MS / 1000)}s: GET ${readyPath}: ${last}\n${log}`);
    }
    await new Promise(r => setTimeout(r, 200));
  }
  // headers: extra request headers, such as who is calling (x-user-id, x-user-role) for an app with users.
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json };
  };
  const stop = () => { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} };
  // base: the app's origin, for a check that sends or reads something other than JSON (a file upload, a CSV).
  return { call, stop, base };
}

export const APP_DIR = process.env.APP_DIR;
if (!APP_DIR) throw new Error('set APP_DIR to the implementation folder');
