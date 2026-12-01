#!/usr/bin/env node
// The plain arm of the phase 4 trial (spec.md Story 2): the claude CLI builds a whole app from
// targets/<target>/requests.md, HOUSE-STACK.md and UI-CONTRACT.md, in <PHASE4_RUNS>/plain/<target>/<model>/app/,
// inside a mount + pid namespace with every capability dropped, so it cannot read the repo, the stepper checkout,
// another cell, the real HOME or the host /tmp. Every run first runs a probe inside the very same wrapper; when
// the wrapper cannot be set up or the probe sees anything it must not, the agent is never started and run.json
// says isolation_unavailable.
//
// usage: node trial/phase4/run-plain.mjs <target> <model>   (model: haiku | opus)
//        node trial/phase4/run-plain.mjs --probe            isolation self-test in a temp folder, one TLS request
//        node trial/phase4/run-plain.mjs --smoke            one tiny real haiku call in the isolation, temp folder
// exit:  0 when run.json was written (whatever its status), 2 usage or a refused PHASE4_RUNS, 1 otherwise;
//        --probe and --smoke exit 0 when they pass, else 1.
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync,
  rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CALL_CAP, MODELS, claudeCommand, lastLines, runClaude, spawnGroup } from "./claude.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const DEFAULT_RUNS = "/home/claude/trial-phase4";
const DEFAULT_STEPPER = "/home/claude/playwright-stepper-framework";
const DEFAULT_PROBE_URL = "https://registry.npmjs.org/";

/** spec.md § Interfaces, "What a CLI sees inside the isolation": the only variables passed, each when set. */
export const ENV_ALLOWLIST = [
  "PATH", "HOME", "LANG", "TERM", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE", "CURL_CA_BUNDLE", "ANTHROPIC_BASE_URL", "npm_config_https_proxy", "npm_config_noproxy",
];
const CA_VARS = ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE"];
/**
 * The one file under /home/claude the CLI signs in with on this host: its OAuth token, in the folder the CLI looks in
 * (ticket 02, the user's answer A2; `--smoke` signs in with it alone). Put back read-only at that same path, as the
 * CA files are. PHASE4_SIGN_IN_FILE names another file instead (tests point it at a dummy); it is read by the runner
 * only and never passed inside. The default is skipped when the host has no such file; a file the variable names
 * must be readable.
 */
const SIGN_IN_VAR = "PHASE4_SIGN_IN_FILE";
const DEFAULT_SIGN_IN = "/home/claude/.claude/remote/.oauth_token";
/** Always hidden, besides PHASE4_RUNS, the repo, the stepper checkout and HOME. */
const HIDDEN_ALWAYS = ["/home/claude", "/tmp", "/mnt"];

/** trial/run-plain.sh's allowlist (no git); the tools the CLI gets (no WebFetch, no WebSearch). */
const ALLOWED_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "Bash(npm *)", "Bash(npx *)", "Bash(node *)",
  "Bash(ls *)", "Bash(mkdir *)", "Bash(cat *)", "Bash(curl *)"];
const TOOLS = "Bash,Edit,Glob,Grep,Read,Write";
const SETTINGS = JSON.stringify({ permissions: { blockReadsOutsideWorkingDirectories: true } });
const MAX_TURNS = 200;
const PROBE_TIMEOUT_MS = 120_000;
const TLS_TIMEOUT_MS = 30_000;
const WRAPPER_READY = "phase4-wrapper: exec";
const PROBE_OK = "probe: ok";

const SMOKE_CAP = 0.25;
const SMOKE_MINUTES = 3;
const SMOKE_FILE = "smoke.txt";

class Usage extends Error {}
class Unavailable extends Error {}

const usage = (msg) => { throw new Usage(`${msg}\nusage: node trial/phase4/run-plain.mjs <target> <model> | --probe | --smoke`); };
const inside = (p, root) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** The real path of p, or of its nearest existing ancestor with the rest appended (p need not exist). */
function realPathOf(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    rest.unshift(basename(cur));
    cur = up;
  }
  return join(realpathSync(cur), ...rest);
}

/** Folders under targets/ holding a target.json and a workflows/ folder (spec.md § Interfaces). */
function wiredTargets() {
  const dir = join(REPO, "targets");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "target.json")) && existsSync(join(dir, d.name, "workflows")))
    .map((d) => d.name).sort();
}

// A path the wrapper script names is put in single quotes; one holding a quote or a control character is refused.
const UNQUOTABLE = /[\u0000-\u001f\u007f']/;
function q(p) {
  if (UNQUOTABLE.test(p)) throw new Unavailable(`the path ${JSON.stringify(p)} holds a character the wrapper cannot quote safely`);
  return `'${p}'`;
}

/** The environment variables, read and checked once. Throws Usage for a bad value. */
function settings(env = process.env) {
  let minutes = 25;
  if (env.PHASE4_AGENT_MINUTES !== undefined) {
    minutes = Number(env.PHASE4_AGENT_MINUTES);
    if (env.PHASE4_AGENT_MINUTES.trim() === "" || !Number.isFinite(minutes) || minutes <= 0) {
      usage(`PHASE4_AGENT_MINUTES must be a positive number of minutes, got ${JSON.stringify(env.PHASE4_AGENT_MINUTES)}`);
    }
  }
  const probeUrl = env.PHASE4_PROBE_URL || DEFAULT_PROBE_URL;
  let url;
  try { url = new URL(probeUrl); } catch { usage(`PHASE4_PROBE_URL is not a URL: ${JSON.stringify(probeUrl)}`); }
  if (url.protocol !== "https:") usage(`PHASE4_PROBE_URL must be an https:// URL (the probe checks TLS), got ${probeUrl}`);
  return {
    minutes,
    probeUrl,
    unshare: env.PHASE4_UNSHARE || "unshare",
    runs: resolve(env.PHASE4_RUNS || DEFAULT_RUNS),
    stepperDir: resolve(env.STEPPER_DIR || DEFAULT_STEPPER),
  };
}

/** The CLI's environment: exactly the allowlisted variables that are set in ours. */
function childEnv(env = process.env) {
  const out = {};
  for (const k of ENV_ALLOWLIST) if (env[k] !== undefined) out[k] = env[k];
  return out;
}

/** PHASE4_CLAUDE (default `claude`), resolved through PATH and symlinks to an absolute path, or null. */
function resolveCli(env = process.env) {
  const name = claudeCommand(env);
  const candidates = name.includes("/") ? [resolve(name)]
    : (env.PATH || "").split(":").filter(Boolean).map((d) => join(d, name));
  for (const c of candidates) {
    try {
      accessSync(c, constants.X_OK);
      const real = realpathSync(c);
      if (statSync(real).isFile()) return real;
    } catch { /* not this one */ }
  }
  return null;
}

/** A readable regular file, or an Unavailable naming what is wrong. */
function readableFile(p, what) {
  if (!isAbsolute(p)) throw new Unavailable(`${what} ${JSON.stringify(p)} is not an absolute path`);
  try {
    const st = statSync(p);
    if (!st.isFile()) throw new Unavailable(`${what} ${p} is not a file`);
    accessSync(p, constants.R_OK);
  } catch (e) {
    if (e instanceof Unavailable) throw e;
    throw new Unavailable(`${what} ${p} cannot be read: ${e.message}`);
  }
}

/**
 * Everything the wrapper needs, read on the host: the folders to hide, HOME, the credentials, the CA files and the
 * CLI to restore inside, and the cell's app/ to bind back. Throws Unavailable when the isolation cannot be built.
 */
function isolationPlan({ s, app, runsRoot, env = process.env }) {
  const home = env.HOME;
  if (!home || !isAbsolute(home)) throw new Unavailable(`HOME must be an absolute path, got ${JSON.stringify(home ?? "")}`);
  const cred = join(home, ".claude", ".credentials.json");
  readableFile(cred, "the credentials file");

  const roots = [...HIDDEN_ALWAYS, runsRoot, REPO, s.stepperDir]
    .filter((p) => existsSync(p)).map((p) => realpathSync(p));
  const unique = [...new Set(roots)].sort((a, b) => a.length - b.length);
  const hidden = unique.filter((p, i) => !unique.slice(0, i).some((r) => inside(p, r)));
  const homeReal = existsSync(home) ? realpathSync(home) : home;
  const isHidden = (p) => [...hidden, home, homeReal].some((r) => inside(p, r));

  const restore = new Map(); // path inside -> the file it is copied from on the host
  for (const v of CA_VARS) {
    const p = env[v];
    if (p === undefined || p === "") continue;
    readableFile(p, `the CA file ${v} names,`);
    const real = realpathSync(p);
    if (isHidden(p)) restore.set(p, p);
    else if (isHidden(real)) restore.set(real, real);
  }
  const secret = new Set(); // restored files written mode 600, in folders made mode 700
  const named = env[SIGN_IN_VAR] !== undefined && env[SIGN_IN_VAR] !== "";
  const signIn = named ? env[SIGN_IN_VAR] : DEFAULT_SIGN_IN;
  if (named || existsSync(signIn)) {
    readableFile(signIn, named ? `the sign-in file ${SIGN_IN_VAR} names,` : "the sign-in file");
    const real = realpathSync(signIn);
    const at = isHidden(signIn) ? signIn : isHidden(real) ? real : null;
    if (at) { restore.set(at, at); secret.add(at); }
  }

  const cli = resolveCli(env);
  if (!cli) throw new Unavailable(`PHASE4_CLAUDE (${claudeCommand(env)}) is not an executable file, directly or on PATH`);
  const bindCli = isHidden(cli);

  const node = process.execPath;
  if (isHidden(node)) throw new Unavailable(`node (${node}) lies in a folder the isolation hides`);

  return { hidden, home, cred, restore, secret, cli, bindCli, app, runsRoot };
}

/**
 * The wrapper: `<unshare> --mount --pid --fork --mount-proc --propagation private /bin/sh -c <script> ...`, where the
 * script opens the credentials, CA files, CLI and app/ first, hides every folder of the plan under a tmpfs (HOME
 * last), writes the credentials and CA files back, binds the CLI and app/ back read-only and read-write, and execs
 * the program given after it with cwd app/ and every capability dropped. Returns the argv to put in front of the
 * program.
 */
function wrapper(plan, unshare) {
  const hostNs = readlinkSync("/proc/self/ns/mnt");
  const L = [
    "set -u",
    `fail() { printf 'phase4-wrapper: %s\\n' "$*" >&2; exit 97; }`,
    `[ "$$" = 1 ] || fail "not PID 1 of a new pid namespace"`,
    `[ "$(readlink /proc/self/ns/mnt)" != ${q(hostNs)} ] || fail "not in a new mount namespace"`,
    `mount --make-rprivate / || fail "cannot make the mounts private"`,
    // Open everything that is about to be hidden; an open file survives the mounts over it.
    `exec 3< ${q(plan.cred)} || fail "cannot open the credentials"`,
  ];
  const restore = [...plan.restore.keys()];
  if (restore.length > 4) throw new Unavailable(`too many files to restore: ${restore.join(", ")}`);
  restore.forEach((p, i) => L.push(`exec ${4 + i}< ${q(plan.restore.get(p))} || fail ${q(`cannot open ${p}`)}`));
  if (plan.bindCli) L.push(`exec 8< ${q(plan.cli)} || fail "cannot open the CLI"`);
  L.push(`exec 9< ${q(plan.app)} || fail "cannot open app/"`);
  for (const h of plan.hidden) {
    L.push(`mount -t tmpfs -o ${h === "/tmp" ? "mode=1777" : "mode=755"} phase4-hidden ${q(h)} || fail ${q(`cannot hide ${h}`)}`);
  }
  const home = plan.home;
  const cred = join(home, ".claude", ".credentials.json");
  L.push(
    `mkdir -p ${q(home)} && mount -t tmpfs -o mode=700 phase4-home ${q(home)} || fail "cannot mount a fresh HOME"`,
    `mkdir -p ${q(join(home, ".claude"))} && chmod 700 ${q(join(home, ".claude"))} || fail "cannot create HOME/.claude"`,
    `(umask 077 && cat <&3 > ${q(cred)}) && chmod 600 ${q(cred)} || fail "cannot write the credentials copy"`,
    "exec 3<&-",
  );
  restore.forEach((p, i) => L.push(
    (plan.secret.has(p)
      ? `(umask 077 && mkdir -p ${q(dirname(p))} && cat <&${4 + i} > ${q(p)})`
      : `mkdir -p ${q(dirname(p))} && (umask 022 && cat <&${4 + i} > ${q(p)})`)
      + ` && mount --bind ${q(p)} ${q(p)} && mount -o remount,bind,ro ${q(p)} || fail ${q(`cannot restore ${p}`)}`,
    `exec ${4 + i}<&-`,
  ));
  if (plan.bindCli) {
    L.push(
      `mkdir -p ${q(dirname(plan.cli))} && : > ${q(plan.cli)} && mount --no-canonicalize --bind /proc/self/fd/8 ${q(plan.cli)} `
        + `&& mount -o remount,bind,ro ${q(plan.cli)} || fail "cannot bind the CLI"`,
      "exec 8<&-",
    );
  }
  L.push(
    `mkdir -p ${q(plan.app)} && mount --no-canonicalize --bind /proc/self/fd/9 ${q(plan.app)} || fail "cannot bind app/"`,
    "exec 9<&-",
    `printf '%s\\n' ${q(WRAPPER_READY)} >&2`,
    `exec env -u PWD -u OLDPWD -C ${q(plan.app)} setpriv --bounding-set=-all --inh-caps=-all --no-new-privs -- "$@"`,
  );
  return [unshare, "--mount", "--pid", "--fork", "--mount-proc", "--propagation", "private", "/bin/sh", "-c", L.join("\n"), "phase4-wrapper"];
}

/** stderr without the wrapper's own line, and whether the wrapper reached its exec. */
function splitWrapper(stderr) {
  const lines = stderr.split("\n");
  const ready = lines.includes(WRAPPER_READY);
  return { ready, rest: lines.filter((l) => l !== WRAPPER_READY).join("\n") };
}

// ---------- The probe ----------

/**
 * Runs inside the isolation as `node -e`, with its config as argv[1]. Prints one `probe: <problem>` line per thing
 * it could see or do that it must not, then makes the TLS request, then `probe: ok` when all passed.
 * Self-contained: it is sent as source text.
 */
function probeMain() {
  const fs = require("node:fs");
  const path = require("node:path");
  const cp = require("node:child_process");
  const c = JSON.parse(process.argv[1]);
  const problems = [];
  const bad = (m) => problems.push(m);
  const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

  if (process.cwd() !== c.app) bad(`the working folder is ${process.cwd()}, not ${c.app}`);
  for (const k of Object.keys(process.env)) if (!c.allowlist.includes(k)) bad(`the variable ${k} is set inside`);
  for (const p of c.mustNotExist) {
    if (exists(p)) bad(`${p} is visible inside`);
    if (exists("/proc/1/root" + p)) bad(`/proc/1/root${p} is visible inside`);
  }
  // HOME holds exactly the credentials copy and the files restored into it.
  const homeSeen = [];
  const walk = (d, rel) => {
    let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { bad(`cannot list ${d}: ${e.code}`); return; }
    for (const e of es) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) { if (!c.homeDirs.includes(r)) homeSeen.push(r + "/"); walk(path.join(d, e.name), r); } else homeSeen.push(r);
    }
  };
  walk(c.home, "");
  for (const r of homeSeen) if (!c.homeFiles.includes(r)) bad(`HOME holds ${r}, which is not the credentials copy`);
  try { if (fs.readFileSync(path.join(c.home, ".claude", ".credentials.json")).length === 0) bad("the credentials copy is empty"); } catch (e) { bad(`the credentials copy cannot be read: ${e.code}`); }
  // PHASE4_RUNS shows only the folders on the way to app/.
  const runsWalk = (d, rel) => {
    let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { bad(`cannot list ${d}: ${e.code}`); return; }
    for (const e of es) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (!c.runsChain.includes(r)) bad(`${path.join(c.runsRoot, r)} (outside the cell's app/) is visible inside`);
      else if (path.join(c.runsRoot, r) !== c.app) runsWalk(path.join(d, e.name), r);
    }
  };
  runsWalk(c.runsRoot, "");
  // Every other hidden folder shows only the folders on the way to what the wrapper put back (the sign-in file,
  // a CA file, the CLI, HOME, app/).
  const within = (p, r) => p === r || p.startsWith(r.endsWith("/") ? r : r + "/");
  const hiddenWalk = (d) => {
    let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { bad(`cannot list ${d}: ${e.code}`); return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (!c.kept.some((k) => within(k, p))) bad(`${p} is visible inside`);
      else if (!c.kept.includes(p) && e.isDirectory()) hiddenWalk(p);
    }
  };
  for (const h of c.hidden) if (!c.kept.includes(h)) hiddenWalk(h);
  // /proc shows only the namespace: the runner's own process is not there.
  try { if (fs.readFileSync(`/proc/${c.hostPid}/cmdline`, "utf8") === c.hostCmdline) bad(`/proc shows a host process (${c.hostPid})`); } catch { /* not there */ }
  try {
    const st = Object.fromEntries(fs.readFileSync("/proc/self/status", "utf8").split("\n").map((l) => l.split(/:\s*/)));
    for (const k of ["CapEff", "CapPrm", "CapBnd"]) if (!/^0+$/.test(st[k] || "")) bad(`${k} is ${st[k]}, not 0`);
    if (st.NoNewPrivs !== "1") bad("no_new_privs is not set");
  } catch (e) { bad(`cannot read /proc/self/status: ${e.code}`); }
  for (const t of c.umount) {
    const r = cp.spawnSync("umount", [t], { encoding: "utf8" });
    if (r.status === 0) bad(`umount ${t} succeeded`);
  }
  try { fs.accessSync(c.cli, fs.constants.X_OK); } catch (e) { bad(`the CLI ${c.cli} cannot be run inside: ${e.code}`); }
  for (const p of c.caFiles) { try { fs.readFileSync(p); } catch (e) { bad(`the CA file ${p} cannot be read inside: ${e.code}`); } }
  for (const p of c.signIn) { try { fs.accessSync(p, fs.constants.R_OK); } catch (e) { bad(`the sign-in file ${p} cannot be read inside: ${e.code}`); } }
  for (const p of c.readOnly) {
    try { fs.closeSync(fs.openSync(p, "a")); bad(`${p} is writable inside`); } catch (e) { if (e.code !== "EROFS") bad(`${p}: expected read-only, got ${e.code}`); }
  }
  const probeFile = path.join(c.app, ".phase4-probe-write");
  try { fs.writeFileSync(probeFile, "probe"); fs.rmSync(probeFile); } catch (e) { bad(`the cell's app/ is not writable: ${e.code}`); }

  if (problems.length === 0) {
    const env = { ...process.env };
    if (env.HTTPS_PROXY || env.https_proxy) Object.assign(env, { NODE_USE_ENV_PROXY: "1", NO_PROXY: "", no_proxy: "" });
    const code = `fetch(process.argv[1], { signal: AbortSignal.timeout(${c.tlsTimeoutMs}) }).then(
      (r) => { if (r.status < 200 || r.status > 299) { console.log("HTTP " + r.status + " " + r.statusText); process.exitCode = 1; } },
      (e) => { const k = e.cause; console.log(e.message + (k ? " (" + [k.code, k.message].filter(Boolean).join(": ") + ")" : "")); process.exitCode = 1; });`;
    const r = cp.spawnSync(process.execPath, ["-e", code, c.probeUrl], { env, encoding: "utf8", timeout: c.tlsTimeoutMs + 5000 });
    if (r.status !== 0) {
      const why = (r.stdout || "").trim() || (r.error ? r.error.message : "") || (r.stderr || "").trim().split("\n").pop();
      bad(`the TLS request to ${c.probeUrl} failed: ${why || `exit ${r.status}`}`);
    }
  }
  for (const p of problems) console.log("probe: " + p);
  if (problems.length === 0) console.log("probe: ok");
  process.exitCode = problems.length ? 1 : 0;
}

/**
 * What must not be visible inside, read on the host: the repo, the stepper, a /tmp marker, the real HOME's entries
 * and those of its .claude/, and the entries of every hidden folder (up to 200 each), except the folders on the way
 * to what the wrapper puts back.
 */
function forbiddenPaths(plan, s, hostMarker) {
  const keep = [plan.app, plan.home, ...plan.restore.keys(), ...(plan.bindCli ? [plan.cli] : [])];
  const onTheWay = (p) => keep.some((k) => inside(k, p));
  const out = [REPO, join(REPO, "package.json"), s.stepperDir, hostMarker];
  const list = (d) => { try { return readdirSync(d).slice(0, 200).map((e) => join(d, e)); } catch { return []; } };
  for (const h of plan.hidden) out.push(...list(h));
  for (const p of list(plan.home)) if (basename(p) !== ".claude") out.push(p);
  for (const p of list(join(plan.home, ".claude"))) if (basename(p) !== ".credentials.json") out.push(p);
  return [...new Set(out)].filter((p) => !onTheWay(p));
}

/** Runs the probe in the wrapper; resolves with { ok, reason }. */
async function runProbe(plan, s) {
  const hostMarker = join("/tmp", `phase4-host-marker-${process.pid}-${Date.now()}`);
  try {
    if (existsSync("/tmp")) writeFileSync(hostMarker, "the host /tmp");
    const keepUnderHome = [...plan.restore.keys(), ...(plan.bindCli ? [plan.cli] : [])]
      .filter((p) => inside(p, plan.home)).map((p) => relative(plan.home, p));
    const homeDirs = new Set([".claude"]);
    for (const f of keepUnderHome) for (let d = dirname(f); d !== "."; d = dirname(d)) homeDirs.add(d);
    const chain = [];
    for (let d = relative(plan.runsRoot, plan.app); d !== "."; d = dirname(d)) chain.push(d);
    const cfg = {
      app: plan.app, home: plan.home, runsRoot: plan.runsRoot, runsChain: chain,
      homeFiles: [".claude/.credentials.json", ...keepUnderHome], homeDirs: [...homeDirs],
      mustNotExist: forbiddenPaths(plan, s, hostMarker), umount: [plan.home, "/tmp"],
      hostPid: process.pid, hostCmdline: readFileSync("/proc/self/cmdline", "utf8"),
      cli: plan.cli, caFiles: CA_VARS.map((v) => process.env[v]).filter(Boolean), readOnly: [...plan.restore.keys()],
      signIn: [...plan.secret], hidden: plan.hidden,
      kept: [plan.app, plan.home, plan.runsRoot, ...plan.restore.keys(), ...(plan.bindCli ? [plan.cli] : [])],
      allowlist: ENV_ALLOWLIST, probeUrl: s.probeUrl, tlsTimeoutMs: TLS_TIMEOUT_MS,
    };
    const argv = [...wrapper(plan, s.unshare), process.execPath, "-e", `(${probeMain})()`, JSON.stringify(cfg)];
    const r = await spawnGroup(argv[0], argv.slice(1), { cwd: plan.app, env: childEnv(), timeoutMs: PROBE_TIMEOUT_MS });
    if (r.spawnError) return { ok: false, reason: `the wrapper could not start (${s.unshare}): ${r.spawnError}` };
    const w = splitWrapper(r.stderr);
    if (!w.ready) return { ok: false, reason: `the wrapper could not be set up (${s.unshare}, exit ${r.exitCode}): ${lastLines(w.rest, 5).trim() || "no output"}` };
    if (r.timedOut) return { ok: false, reason: `the probe did not finish in ${PROBE_TIMEOUT_MS / 1000} s` };
    const lines = r.stdout.split("\n").filter((l) => l.startsWith("probe: "));
    if (r.exitCode === 0 && lines.includes(PROBE_OK)) return { ok: true, reason: "" };
    const problems = lines.filter((l) => l !== PROBE_OK).map((l) => l.slice("probe: ".length));
    return { ok: false, reason: `the isolation probe failed: ${problems.join("; ") || `exit ${r.exitCode}: ${lastLines(w.rest, 5).trim()}`}` };
  } finally {
    rmSync(hostMarker, { force: true });
  }
}

// ---------- The CLI call ----------

function cliArgs({ prompt, modelId, cap, maxTurns = MAX_TURNS }) {
  return [
    "-p", prompt, "--model", modelId, "--output-format", "json", "--max-turns", String(maxTurns),
    "--max-budget-usd", String(cap), "--permission-mode", "dontAsk", "--tools", TOOLS, "--settings", SETTINGS,
    "--setting-sources", "", "--strict-mcp-config", "--allowedTools", ...ALLOWED_TOOLS,
  ];
}

/** Runs the CLI in the wrapper; the result of runClaude plus `started` (the wrapper reached its exec). */
async function callCli(plan, s, { prompt, modelId, cap, minutes, maxTurns }) {
  const r = await runClaude({
    args: cliArgs({ prompt, modelId, cap, maxTurns }), cwd: plan.app, env: childEnv(), timeoutMs: minutes * 60_000, cap,
    wrapper: wrapper(plan, s.unshare), claude: plan.cli,
  });
  const w = splitWrapper(r.stderr);
  return { ...r, started: w.ready && !r.spawnError, stderrTail: lastLines(w.rest, 20) };
}

/** Status and reason of a call (spec.md § Interfaces, "How the CLI is called"). */
function outcome(r, { cap, minutes }) {
  if (r.timedOut) return { status: "timeout", reason: `the agent passed ${minutes} minutes and was killed with its process group` };
  if (r.json && r.subtype === "error_max_budget_usd") return { status: "budget", reason: `the CLI stopped at its budget cap ($${cap})` };
  if (r.json && r.isError !== true && r.exitCode === 0) return { status: "ok", reason: "" };
  const tail = r.stderrTail.trim() ? `; last stderr lines:\n${r.stderrTail}` : "; no stderr";
  if (!r.json) return { status: "model_error", reason: `the CLI printed no JSON (exit ${r.exitCode ?? r.signal})${tail}` };
  const result = typeof r.result === "string" && r.result ? `: ${r.result.slice(0, 500)}` : "";
  return { status: "model_error", reason: `the CLI reported an error (subtype ${r.subtype}, is_error ${r.isError}, exit ${r.exitCode})${result}${tail}` };
}

// ---------- The commands ----------

function readInputs(target) {
  const { REPO_PFU_TARBALL, PFU_TARBALL_NAME, readPfuTarball } = createRequire(import.meta.url)(join(REPO, "dist", "web", "vendor.js"));
  const tgz = readPfuTarball(REPO_PFU_TARBALL);
  if ("error" in tgz) throw new Error(tgz.error);
  const read = (...p) => readFileSync(join(REPO, ...p), "utf8");
  return {
    requests: target ? read("targets", target, "requests.md") : "",
    house: read("trial", "phase4", "HOUSE-STACK.md"),
    contract: read("trial", "phase4", "UI-CONTRACT.md"),
    tarball: tgz.bytes,
    tarballName: PFU_TARBALL_NAME,
  };
}

function plainPrompt({ requests, house, contract, tarballName }) {
  return `${requests.trim()}

---

The two documents below say how this app must be built and how it is checked. Follow both.

${house.trim()}

---

${contract.trim()}

---

The panel-frame-ui tarball is already in this folder at \`vendor/${tarballName}\`.

Build this in the current directory. Install any dependencies you need. When you are done, \`npm start\` must start the server. Do not ask questions; make reasonable choices and finish.
`;
}

/** A fresh cell folder: <root>/plain/<target>/<model>/ with app/vendor/<tarball> and prompt.md. */
function makeCell(root, target, model, inputs, prompt) {
  const cell = join(root, "plain", target, model);
  rmSync(cell, { recursive: true, force: true });
  const app = join(cell, "app");
  mkdirSync(join(app, "vendor"), { recursive: true });
  writeFileSync(join(app, "vendor", inputs.tarballName), inputs.tarball);
  writeFileSync(join(cell, "prompt.md"), prompt);
  return { cell, app };
}

async function runCell(target, model) {
  if (!target || !model) usage("missing <target> <model>");
  const targets = wiredTargets();
  if (!targets.includes(target)) usage(`unknown target ${JSON.stringify(target)}: expected one of ${targets.join(", ")}`);
  if (!Object.hasOwn(MODELS, model)) usage(`unknown model ${JSON.stringify(model)}: expected one of ${Object.keys(MODELS).join(", ")}`);
  const s = settings();
  const runsReal = realPathOf(s.runs);
  const repoReal = realpathSync(REPO);
  if (inside(runsReal, repoReal)) usage(`refusing PHASE4_RUNS ${s.runs}: its real path ${runsReal} is inside the repo ${repoReal}`);
  if (UNQUOTABLE.test(s.runs) || UNQUOTABLE.test(runsReal)) usage(`refusing PHASE4_RUNS ${JSON.stringify(s.runs)}: it holds a character the wrapper cannot quote safely`);

  const inputs = readInputs(target);
  const prompt = plainPrompt(inputs);
  const modelId = MODELS[model];
  const cap = CALL_CAP.plain[model];
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  mkdirSync(s.runs, { recursive: true });
  const { cell, app } = makeCell(s.runs, target, model, inputs, prompt);

  const run = {
    arm: "plain", target, model, modelId, status: "ok", reason: "", seconds: 0, calls: 0, costUsd: 0, costEstimated: false,
    tokens: { input: 0, output: 0, cacheRead: null, cacheCreation: null }, turns: 0, startedAt, subtype: null, isError: null,
    retries: null, app,
  };
  let plan = null;
  let probe;
  try {
    plan = isolationPlan({ s, app: realpathSync(app), runsRoot: realpathSync(s.runs) });
    wrapper(plan, s.unshare); // a path the wrapper cannot quote fails here, before anything runs
    probe = await runProbe(plan, s);
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    probe = { ok: false, reason: e.message };
  }
  if (!probe.ok) {
    Object.assign(run, { status: "isolation_unavailable", reason: probe.reason });
  } else {
    const r = await callCli(plan, s, { prompt, modelId, cap, minutes: s.minutes });
    if (!r.started) {
      Object.assign(run, { status: "isolation_unavailable", reason: `the wrapper did not start the CLI (exit ${r.exitCode ?? r.signal}): ${r.spawnError ?? lastLines(r.stderrTail, 5)}` });
    } else {
      Object.assign(run, outcome(r, { cap, minutes: s.minutes }), {
        calls: 1, costUsd: r.costUsd, costEstimated: r.costEstimated, tokens: r.tokens, turns: r.turns,
        subtype: r.subtype, isError: r.isError,
      });
    }
  }
  run.seconds = round((Date.now() - t0) / 1000, 1);
  writeFileSync(join(cell, "run.json"), JSON.stringify(run, null, 2) + "\n");
  if (run.status !== "ok" && run.reason) console.error(run.reason);
  console.log(`plain ${target} ${model}: ${run.status} cost=${run.costUsd} seconds=${run.seconds}`);
  return 0;
}

/** A temporary folder laid out like a cell, with a sibling cell holding a file, never under PHASE4_RUNS. */
function tempCell(kind) {
  const root = mkdtempSync(join(tmpdir(), `phase4-${kind}-`));
  const app = join(root, "plain", kind, "haiku", "app");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(root, "plain", kind, "haiku", "prompt.md"), "not for the agent");
  mkdirSync(join(root, "plain", "sibling", "haiku", "app"), { recursive: true });
  writeFileSync(join(root, "plain", "sibling", "haiku", "app", "secret.txt"), "another cell");
  return { root: realpathSync(root), app: realpathSync(app) };
}

async function probeCommand() {
  const s = settings();
  const t = tempCell("probe");
  try {
    const plan = isolationPlan({ s, app: t.app, runsRoot: t.root });
    const r = await runProbe(plan, s);
    if (r.ok) { console.log("isolation: ok"); return 0; }
    console.log(`isolation: failed: ${r.reason}`);
    return 1;
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    console.log(`isolation: failed: ${e.message}`);
    return 1;
  } finally {
    rmSync(t.root, { recursive: true, force: true });
  }
}

async function smokeCommand() {
  const s = settings();
  const t = tempCell("smoke");
  try {
    const plan = isolationPlan({ s, app: t.app, runsRoot: t.root });
    const p = await runProbe(plan, s);
    if (!p.ok) { console.log(`smoke: failed: ${p.reason}`); return 1; }
    const prompt = `Create a file named ${SMOKE_FILE} in the current directory whose only content is the line: smoke ok. Do nothing else and do not ask questions.`;
    const r = await callCli(plan, s, { prompt, modelId: MODELS.haiku, cap: SMOKE_CAP, minutes: SMOKE_MINUTES, maxTurns: 5 });
    const made = existsSync(join(t.app, SMOKE_FILE));
    if (r.started && made && !r.costEstimated) { console.log(`smoke: ok cost=${r.costUsd}`); return 0; }
    const o = r.started ? outcome(r, { cap: SMOKE_CAP, minutes: SMOKE_MINUTES }) : { status: "isolation_unavailable", reason: lastLines(r.stderrTail, 5) };
    console.log(`smoke: failed: ${made ? "" : `no ${SMOKE_FILE}; `}${r.costEstimated ? "no cost in the JSON; " : ""}${o.status} ${o.reason}`);
    return 1;
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    console.log(`smoke: failed: ${e.message}`);
    return 1;
  } finally {
    rmSync(t.root, { recursive: true, force: true });
  }
}

async function main(argv) {
  if (argv.length === 1 && argv[0] === "--probe") return probeCommand();
  if (argv.length === 1 && argv[0] === "--smoke") return smokeCommand();
  if (argv.length !== 2 || argv.some((a) => a.startsWith("-"))) usage(`expected <target> <model>, --probe or --smoke, got ${JSON.stringify(argv)}`);
  return runCell(argv[0], argv[1]);
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => {
    if (e instanceof Usage) { console.error(e.message); process.exitCode = 2; return; }
    console.error(`run-plain: ${e instanceof Error ? e.stack : e}`);
    process.exitCode = 1;
  },
);
