// Starts a built app on a free port and waits for it to answer, in its own process group so that every child it
// started dies with it (trial/accept-ui.mjs's startApp, as a module). Both backends start with `npm start`: the
// TypeScript app runs `node src/server/main.ts`, the Python app `.venv/bin/python -m server.main` (python/render.ts).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as net from "node:net";
import { join } from "node:path";

export class AppStartError extends Error {
  override name = "AppStartError";
}

export type AppKind = "typescript" | "python";

/** Which backend generated the app, from the files its .codegen-manifest.json lists; refuses a folder that is not a generated app. */
export function appKind(appDir: string): AppKind {
  const file = join(appDir, ".codegen-manifest.json");
  if (!existsSync(file)) throw new AppStartError(`${appDir} has no .codegen-manifest.json: it is not an app the generator wrote`);
  let files: string[];
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as { generator?: unknown; files?: Record<string, unknown> };
    if (m.generator !== "seeded-codegen" || typeof m.files !== "object" || m.files === null) throw new Error("not a generator manifest");
    files = Object.keys(m.files);
  } catch (e) {
    throw new AppStartError(`${file} cannot be read as the generator's manifest (${(e as Error).message})`);
  }
  if (files.includes("server/main.py")) return "python";
  if (files.includes("src/server/main.ts")) return "typescript";
  throw new AppStartError(`${file} lists neither src/server/main.ts nor server/main.py: unknown backend`);
}

export interface StartOptions {
  /** Default: a free port. */
  port?: number;
  /** Polled until something answers; any HTTP answer counts (the generated apps have no /health route: a 404 proves the server is up). Default /health. */
  healthPath?: string;
  /** Default 60 000. */
  timeoutMs?: number;
  pollMs?: number;
  env?: NodeJS.ProcessEnv;
  /** Default `npm start --silent`. */
  command?: { cmd: string; args: string[] };
  /** Skip the manifest check (an app that is not the generator's, such as a test fixture). */
  anyApp?: boolean;
}

export interface StartedApp {
  base: string;
  port: number;
  kind: AppKind | null;
  /** The process group's leader. */
  pid: number;
  /** Kills the process group and waits for it to be gone; safe to call twice. */
  stop(): Promise<void>;
  /** What the app printed so far. */
  output(): string;
}

/** A port nothing listens on right now. */
export function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => res(p));
    });
  });
}

// Every group still running: killed when this process exits, however it exits.
const live = new Set<ChildProcess>();
const killGroup = (c: ChildProcess, sig: NodeJS.Signals = "SIGKILL"): void => {
  try { if (c.pid !== undefined) process.kill(-c.pid, sig); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e; }
};
/** Kills every app group this process started and has not stopped (a signal handler's one call). */
export function killAllApps(): void {
  for (const c of live) killGroup(c);
  live.clear();
}
process.on("exit", killAllApps);

const tail = (t: string): string => t.trimEnd().split("\n").slice(-15).join("\n");

export async function startApp(appDir: string, opts: StartOptions = {}): Promise<StartedApp> {
  const kind = opts.anyApp ? null : appKind(appDir);
  const port = opts.port ?? (await freePort());
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const pollMs = opts.pollMs ?? 200;
  const health = opts.healthPath ?? "/health";
  const env: NodeJS.ProcessEnv = { ...process.env, ...opts.env, PORT: String(port) };
  delete env.NODE_TEST_CONTEXT;   // under an outer `node --test`, keep that runner's context out
  delete env.PGLITE_DATA_DIR;     // in memory: every start begins empty
  const { cmd, args } = opts.command ?? { cmd: "npm", args: ["start", "--silent"] };
  let output = "";
  const child = spawn(cmd, args, { cwd: appDir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  live.add(child);
  child.stdout?.on("data", (d) => { output += d; });
  child.stderr?.on("data", (d) => { output += d; });
  let exited = false;
  let spawnError: Error | null = null;
  const closed = new Promise<void>((r) => child.on("close", () => { exited = true; r(); }));
  child.on("error", (e) => { spawnError = e; exited = true; });

  const stop = async (): Promise<void> => {
    killGroup(child);
    live.delete(child);
    if (!exited) await Promise.race([closed, new Promise((r) => setTimeout(r, 3000))]);
  };

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (spawnError !== null || exited) {
      await stop();
      throw new AppStartError(`the app exited before answering${spawnError ? ` (${(spawnError as Error).message})` : ""}:\n${tail(output)}`);
    }
    try {
      await fetch(base + health, { redirect: "manual", signal: AbortSignal.timeout(2000) });
      break;
    } catch {
      if (Date.now() > deadline) {
        await stop();
        throw new AppStartError(`the app did not answer ${health} within ${timeoutMs / 1000}s:\n${tail(output)}`);
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
  return { base, port, kind, pid: child.pid!, stop, output: () => output };
}
