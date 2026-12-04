// The claude CLI, as both phase 4 arm runners call it: the model table, the budget caps (spec.md § Decisions,
// Limits), and one function that runs the CLI in its own process group under a time limit and reads its JSON.
// A call that left no `total_cost_usd` (killed on timeout, no parseable JSON) counts at its per-call cap, with
// `costEstimated: true` (spec.md § Interfaces, "Cost of a run"); so does one whose stdout was cut at its limit.
import { spawn } from "node:child_process";

export const MODELS = Object.freeze({ haiku: "claude-haiku-5-5", opus: "claude-opus-5-5" });

/** `--max-budget-usd` of one call. */
export const CALL_CAP = Object.freeze({
  plain: Object.freeze({ haiku: 1, opus: 4 }),
  seeded: Object.freeze({ haiku: 0.25, opus: 1 }),
});

/** The most one seeded run calls the CLI: one spec, at most 3 retries, one custom-file call. */
export const SEEDED_MAX_CALLS = 5;

/** What the driver reserves for a cell's arm run: plain one call, seeded 5 x its per-call cap. */
export const CELL_CAP = Object.freeze({
  plain: Object.freeze({ haiku: CALL_CAP.plain.haiku, opus: CALL_CAP.plain.opus }),
  seeded: Object.freeze({ haiku: SEEDED_MAX_CALLS * CALL_CAP.seeded.haiku, opus: SEEDED_MAX_CALLS * CALL_CAP.seeded.opus }),
});

/**
 * The most a seeded run may spend in all (the run ledger, spec.md WP2.2): RUN_CAP_USD, else 3 x the model's call cap.
 * A call is not started when what is spent plus its own cap would pass this. Throws a TypeError for a bad RUN_CAP_USD.
 */
export function runCapUsd(model, env = process.env) {
  const raw = env.RUN_CAP_USD;
  if (raw === undefined || raw === "") return 3 * CALL_CAP.seeded[model];
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new TypeError(`RUN_CAP_USD must be a positive number of US dollars, got ${JSON.stringify(raw)}`);
  return n;
}

/**
 * One user turn for `--input-format stream-json`: the text, then each PNG as a base64 image block, as one JSON line.
 * Checked against claude 2.1.336 (the finish-gate spike): the CLI forwards the image block to the API as it is.
 */
export function streamUserMessage(text, pngBase64List = []) {
  const content = [{ type: "text", text }, ...pngBase64List.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/png", data } }))];
  return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
}

/** The CLI to run: PHASE4_CLAUDE, else `claude` on PATH. */
export const claudeCommand = (env = process.env) => env.PHASE4_CLAUDE || "claude";

const STDERR_KEEP = 256 * 1024;
// stdout keeps its last STDOUT_KEEP characters once it passes twice that, so the CLI's own last line survives
// whatever was written before it; a cut stdout is reported, and runClaude counts it at the cap.
const STDOUT_KEEP = 16 * 1024 * 1024;

/** The last `n` lines of a text, without a trailing empty line. */
export function lastLines(text, n = 20) {
  const lines = String(text).replace(/\n+$/, "").split("\n");
  return lines.slice(-n).join("\n");
}

/**
 * Runs `cmd args` in its own process group with `cwd` and exactly `env`, stdin closed (or, with `input`, that text and then
 * closed: the CLI's `--input-format stream-json`). After `timeoutMs` the
 * whole group gets SIGTERM, then SIGKILL 2 s later. Never throws: a command that cannot start comes back with
 * `spawnError`. Resolves with { exitCode, signal, stdout, stdoutCut, stderr, seconds, timedOut, spawnError }:
 * stdout is its tail when it passed its limit, and then stdoutCut is true.
 */
export function spawnGroup(cmd, args, { cwd, env, timeoutMs, input }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let stdout = "";
    let stdoutCut = false;
    let stderr = "";
    let timedOut = false;
    let done = false;
    let child;
    const timers = [];
    const finish = (exitCode, signal, spawnError = null) => {
      if (done) return;
      done = true;
      for (const t of timers) clearTimeout(t);
      resolve({ exitCode, signal, stdout, stdoutCut, stderr, seconds: (Date.now() - t0) / 1000, timedOut, spawnError });
    };
    try {
      child = spawn(cmd, args, { cwd, env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: true });
    } catch (e) {
      finish(null, null, e instanceof Error ? e.message : String(e));
      return;
    }
    if (input !== undefined) {
      child.stdin.on("error", () => {}); // a CLI that exits before reading its input is judged by its exit, not by EPIPE
      child.stdin.end(input);
    }
    const killGroup = (sig) => {
      try { process.kill(-child.pid, sig); } catch (e) { if (e.code !== "ESRCH") stderr += `\nphase4: kill ${sig} failed: ${e.message}\n`; }
    };
    child.stdout.on("data", (d) => {
      stdout += d;
      if (stdout.length > 2 * STDOUT_KEEP) { stdout = stdout.slice(-STDOUT_KEEP); stdoutCut = true; }
    });
    child.stderr.on("data", (d) => { stderr += d; if (stderr.length > 2 * STDERR_KEEP) stderr = stderr.slice(-STDERR_KEEP); });
    child.on("error", (e) => finish(null, null, e.message));
    child.on("exit", (code, signal) => {
      // A grandchild that left the group may still hold the pipes open: wait for them a little, not forever.
      killGroup("SIGKILL");
      timers.push(setTimeout(() => finish(code, signal), 5000));
    });
    child.on("close", (code, signal) => finish(code, signal));
    if (timeoutMs !== undefined) {
      timers.push(setTimeout(() => {
        timedOut = true;
        killGroup("SIGTERM");
        timers.push(setTimeout(() => killGroup("SIGKILL"), 2000));
      }, timeoutMs));
    }
  });
}

/** The CLI's JSON from its stdout: the whole text, else the last line that parses as an object; null when none. */
export function parseCliJson(stdout) {
  const text = String(stdout).trim();
  if (!text) return null;
  const tryParse = (s) => { try { const v = JSON.parse(s); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; } };
  const whole = tryParse(text);
  if (whole) return whole;
  for (const line of text.split("\n").reverse()) {
    const v = tryParse(line.trim());
    if (v) return v;
  }
  return null;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** `usage` as tokens: input and output always numbers, the cache counts null when the CLI reported none. */
export function tokensOf(json) {
  const u = json && typeof json.usage === "object" && json.usage ? json.usage : {};
  return {
    input: num(u.input_tokens) ?? 0,
    output: num(u.output_tokens) ?? 0,
    cacheRead: num(u.cache_read_input_tokens),
    cacheCreation: num(u.cache_creation_input_tokens),
  };
}

/**
 * Runs the CLI once: `[...wrapper, claude, ...args]` in its own process group, `cwd`, exactly `env`, killed after
 * `timeoutMs`. `cap` is this call's per-call cap, its cost when the CLI left none or its stdout was cut (the cost
 * read from a cut stdout cannot be told from one an agent wrote). Never throws.
 * Resolves with costUsd, costEstimated, tokens {input, output, cacheRead, cacheCreation}, turns, subtype, isError,
 * sessionId, structuredOutput, result (all from the JSON, null when there is none), json (the parsed object or
 * null), seconds, timedOut, exitCode, signal, spawnError, stdout, stdoutCut, stderr and stderrTail (its last 20 lines).
 */
export async function runClaude({ args, cwd, env, timeoutMs, cap, wrapper = [], claude = claudeCommand(), input }) {
  if (typeof cap !== "number" || !(cap >= 0)) throw new TypeError(`runClaude: cap must be a number, got ${cap}`);
  const argv = [...wrapper, claude, ...args];
  const r = await spawnGroup(argv[0], argv.slice(1), { cwd, env, timeoutMs, input });
  const json = parseCliJson(r.stdout);
  const cost = json && !r.stdoutCut ? num(json.total_cost_usd) : null;
  return {
    costUsd: cost ?? cap,
    costEstimated: cost === null,
    tokens: tokensOf(json),
    turns: json ? num(json.num_turns) ?? 0 : 0,
    subtype: json && typeof json.subtype === "string" ? json.subtype : null,
    isError: json && typeof json.is_error === "boolean" ? json.is_error : null,
    sessionId: json && typeof json.session_id === "string" ? json.session_id : null,
    structuredOutput: json && "structured_output" in json ? json.structured_output : null,
    result: json && "result" in json ? json.result : null,
    json,
    seconds: r.seconds,
    timedOut: r.timedOut,
    exitCode: r.exitCode,
    signal: r.signal,
    spawnError: r.spawnError,
    stdout: r.stdout,
    stdoutCut: r.stdoutCut,
    stderr: r.stderr,
    stderrTail: lastLines(r.stderr, 20),
  };
}
