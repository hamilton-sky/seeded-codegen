// Runs a command in its own process group under a time limit and captures its output: the gate's one way to
// spawn Node and Python children, so a test can replace it with a recording fake.
import { spawn } from "node:child_process";

export interface Capture { code: number | null; signal: NodeJS.Signals | null; output: string; timedOut: boolean }
export type Runner = (cmd: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }) => Promise<Capture>;

const groups = new Set<number>();
process.on("exit", () => { for (const pid of groups) { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } } });

/** Never rejects: a command that cannot start comes back with code null and its error in `output`. */
export const spawnCapture: Runner = (cmd, args, { cwd, env, timeoutMs }) =>
  new Promise((done) => {
    const childEnv = { ...env };
    delete childEnv.NODE_TEST_CONTEXT;
    const proc = spawn(cmd, args, { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let output = "";
    let timedOut = false;
    if (proc.pid !== undefined) groups.add(proc.pid);
    proc.stdout.on("data", (d) => { output += d; });
    proc.stderr.on("data", (d) => { output += d; });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-proc.pid!, "SIGKILL"); } catch { /* gone */ }
    }, timeoutMs);
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      clearTimeout(timer);
      if (proc.pid !== undefined) {
        try { process.kill(-proc.pid, "SIGKILL"); } catch { /* gone */ }   // a grandchild that outlived its parent
        groups.delete(proc.pid);
      }
      done({ code, signal, output, timedOut });
    };
    proc.on("error", (e) => { output += `${cmd}: ${e.message}\n`; finish(null, null); });
    proc.on("close", finish);
  });
