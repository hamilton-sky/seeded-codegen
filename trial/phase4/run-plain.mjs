#!/usr/bin/env node
// The plain arm of the phase 4 trial (spec.md Story 2): the claude CLI builds a whole app from
// targets/<target>/requests.md, HOUSE-STACK.md (HOUSE-STACK-PYTHON.md for a Python target, see stack.mjs) and UI-CONTRACT.md, in <PHASE4_RUNS>/plain/<target>/<model>/app/,
// inside a mount + pid namespace whose root is an allowlist (the system folders read-only, fresh tmpfs at HOME, /tmp,
// /var/tmp, /dev/shm and /run, the cell's app/ read-write, nothing else), as uid 65534 with every capability dropped,
// so it cannot read the repo, the stepper checkout, another cell, the real HOME or the host /tmp, nor write anywhere
// that outlives the run but app/. Every run first runs a probe inside the very same wrapper; when
// the wrapper cannot be set up or the probe sees anything it must not, the agent is never started and run.json
// says isolation_unavailable.
//
// usage: node trial/phase4/run-plain.mjs <target> <model>   (model: haiku | opus)
//        node trial/phase4/run-plain.mjs --probe            isolation self-test in a temp folder, one TLS request
//        node trial/phase4/run-plain.mjs --smoke            one tiny real haiku call in the isolation, temp folder
// exit:  0 when run.json was written (whatever its status), 2 usage or a refused PHASE4_RUNS, 1 otherwise;
//        --probe and --smoke exit 0 when they pass, else 1.
import { accessSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync,
  rmSync, statSync, writeFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CALL_CAP, MODELS, claudeCommand, lastLines, runClaude, spawnGroup } from "./claude.mjs";
import { targetStack } from "./stack.mjs";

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
/**
 * spec.md § Interfaces, "Reachable paths": the system folders, bound read-only (a symlink among them, as /bin, /sbin,
 * /lib and /lib64 are on this host, is made again as the same symlink); then /dev, /proc and the fresh tmpfs folders.
 * Nothing else of the host's root is there.
 */
const SYSTEM = ["/usr", "/bin", "/sbin", "/lib", "/lib64", "/etc", "/opt"];
/** Fresh tmpfs folders besides HOME and /dev/shm, empty when the CLI starts, discarded at the end. */
const FRESH = ["/tmp", "/var/tmp", "/run"];
/** The uid and gid the CLI and the probe run as ("Who it runs as"). */
const NOBODY = 65534;
/** Where the wrapper builds the new root before pivot_root: a tmpfs over the old root's /tmp, detached with it. */
const STAGE = "/tmp";
/** The name a sign-in file must have ("What is refused"). */
const SIGN_IN_NAME = ".oauth_token";

/** trial/run-plain.sh's allowlist (no git); the tools the CLI gets (no WebFetch, no WebSearch). */
const ALLOWED_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "Bash(npm *)", "Bash(npx *)", "Bash(node *)",
  "Bash(ls *)", "Bash(mkdir *)", "Bash(cat *)", "Bash(curl *)"];
/** What a Python target's agent may run besides (HOUSE-STACK-PYTHON.md): the interpreter that makes .venv, and .venv's. */
const PYTHON_TOOLS = ["Bash(python3.13 *)", "Bash(.venv/bin/python *)", "Bash(.venv/bin/pip *)"];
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
/** Node's longest timer: a longer delay overflows and fires at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** Agent text on the terminal: every control character but newline shown as \xNN, so it cannot drive the terminal. */
const printable = (t) => String(t).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

const CA_MAX_BYTES = 8 * 1024 * 1024;
/**
 * Why a CA file is not PEM certificates, or null when it is: at most CA_MAX_BYTES, at least one CERTIFICATE block,
 * every block parsing as an X.509 certificate, and between the blocks nothing but blank lines and `#` comment lines.
 * A CA variable may then not carry another host file (a token, a key) inside the isolation.
 */
function notPemCertificates(p) {
  const size = statSync(p).size;
  if (size > CA_MAX_BYTES) return `it is ${size} bytes, more than a CA bundle's ${CA_MAX_BYTES}`;
  const lines = readFileSync(p, "utf8").split("\n").map((l) => l.replace(/\r$/, ""));
  let certs = 0;
  let block = null; // { start, lines } while inside a certificate block
  for (const [i, line] of lines.entries()) {
    if (block) {
      block.lines.push(line);
      if (line !== "-----END CERTIFICATE-----") continue;
      try {
        new X509Certificate(block.lines.join("\n"));
      } catch (e) {
        return `the certificate at line ${block.start} does not parse: ${e.message}`;
      }
      certs++;
      block = null;
    } else if (line === "-----BEGIN CERTIFICATE-----") {
      block = { start: i + 1, lines: [line] };
    } else if (line.trim() !== "" && !line.startsWith("#")) {
      return `line ${i + 1} is neither part of a certificate, a # comment nor blank`;
    }
  }
  if (block) return `the certificate at line ${block.start} has no END line`;
  return certs === 0 ? "it holds no certificate" : null;
}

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
    if (minutes * 60_000 > MAX_TIMER_MS) {
      usage(`PHASE4_AGENT_MINUTES must be at most ${Math.floor(MAX_TIMER_MS / 60_000)} minutes (Node's longest timer), got ${JSON.stringify(env.PHASE4_AGENT_MINUTES)}`);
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

/** The system entries this host has: a folder to bind read-only, or a symlink to make again. */
function systemEntries() {
  const out = [];
  for (const p of SYSTEM) {
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isSymbolicLink()) out.push({ path: p, link: readlinkSync(p) });
    else if (st.isDirectory()) out.push({ path: p, real: realpathSync(p) });
  }
  return out;
}

/**
 * Everything the wrapper needs, read on the host: the system entries, HOME, the credentials, the files to restore
 * inside (CA files, the sign-in file), the CLI to bind if it lies outside the system folders, and the cell's app/.
 * Throws Unavailable when the isolation cannot be built or a file is refused.
 */
function isolationPlan({ s, app, runsRoot, env = process.env }) {
  if (!env.HOME || !isAbsolute(env.HOME)) throw new Unavailable(`HOME must be an absolute path, got ${JSON.stringify(env.HOME ?? "")}`);
  const home = resolve(env.HOME);
  const cred = join(home, ".claude", ".credentials.json");
  readableFile(cred, "the credentials file");

  const system = systemEntries();
  const sysDirs = system.filter((e) => e.real);
  // Reachable inside without being put back: named under a system entry, and its real path in a system folder.
  const named = (p) => system.some((e) => inside(resolve(p), e.path));
  const realIn = (p) => sysDirs.some((e) => inside(p, e.real) || inside(p, e.path));
  const reachable = (p) => named(p) && realIn(realpathSync(p));
  for (const p of [home, app]) {
    if (named(p) || p === "/") throw new Unavailable(`${p} lies in a system folder the isolation binds read-only`);
  }
  if (["/dev", "/proc"].some((r) => inside(home, r))) throw new Unavailable(`HOME (${home}) lies under /dev or /proc`);

  // What is refused: a sign-in or CA file in the repo, the stepper checkout or PHASE4_RUNS (named or real path).
  const guarded = [["the repo", REPO], ["the stepper checkout (STEPPER_DIR)", s.stepperDir], ["PHASE4_RUNS", runsRoot]]
    .flatMap(([what, p]) => [[what, resolve(p)], ...(existsSync(p) ? [[what, realpathSync(p)]] : [])]);
  const refuseInside = (p, real, what) => {
    for (const [where, root] of guarded) {
      for (const x of [resolve(p), real]) {
        if (inside(x, root)) throw new Unavailable(`${what} ${p} is refused: ${x === real && real !== resolve(p) ? `its real path ${real}` : "it"} lies inside ${where} (${root}); a sign-in or CA file may not come from there`);
      }
    }
  };

  const restore = new Map(); // path inside -> the file it is copied from on the host
  const secret = new Set(); // restored files written mode 600, in folders made mode 700
  const putBack = (p, real) => {
    const at = !named(p) ? resolve(p) : !realIn(real) ? real : null;
    if (at) restore.set(at, real);
    return at;
  };
  for (const v of CA_VARS) {
    const p = env[v];
    if (p === undefined || p === "") continue;
    const what = `the CA file ${v} names,`;
    readableFile(p, what);
    const real = realpathSync(p);
    refuseInside(p, real, what);
    const notPem = notPemCertificates(real);
    if (notPem) throw new Unavailable(`${what} ${p} is refused: a CA file must be PEM certificates, and ${notPem}`);
    putBack(p, real);
  }
  const signInNamed = env[SIGN_IN_VAR] !== undefined && env[SIGN_IN_VAR] !== "";
  const signIn = signInNamed ? env[SIGN_IN_VAR] : DEFAULT_SIGN_IN;
  if (signInNamed || existsSync(signIn)) {
    const what = signInNamed ? `the sign-in file ${SIGN_IN_VAR} names,` : "the sign-in file";
    if (basename(signIn) !== SIGN_IN_NAME) throw new Unavailable(`${what} ${signIn} is refused: its name is not ${SIGN_IN_NAME}`);
    readableFile(signIn, what);
    const real = realpathSync(signIn);
    if (basename(real) !== SIGN_IN_NAME) throw new Unavailable(`${what} ${signIn} is refused: its real path ${real} is not named ${SIGN_IN_NAME}`);
    refuseInside(signIn, real, what);
    const at = putBack(signIn, real);
    if (at) secret.add(at);
  }
  if (restore.size > 4) throw new Unavailable(`too many files to restore: ${[...restore.keys()].join(", ")}`);

  const cli = resolveCli(env);
  if (!cli) throw new Unavailable(`PHASE4_CLAUDE (${claudeCommand(env)}) is not an executable file, directly or on PATH`);
  const bindCli = !reachable(cli);

  const node = process.execPath;
  if (!reachable(node)) throw new Unavailable(`node (${node}) does not lie in a system folder the isolation keeps`);

  // The fresh tmpfs folders, outermost first (HOME may lie inside /tmp or /var/tmp).
  const fresh = [...new Set([...FRESH, home])].sort((a, b) => a.length - b.length);
  return { system, home, cred, restore, secret, cli, bindCli, app, runsRoot, fresh };
}

/** The folders above p, outermost first, without "/". */
function ancestors(p) {
  const out = [];
  for (let d = dirname(p); d !== "/" && d !== "."; d = dirname(d)) out.unshift(d);
  return out;
}

/**
 * The wrapper: `<unshare> --mount --pid --fork --mount-proc --propagation private /bin/sh -c <script> ...`. The script
 * opens the credentials, the files to restore, the CLI and app/ first; builds a new root on a tmpfs (the system
 * folders bound read-only, /dev read-only with a fresh /dev/shm, a read-only /proc, fresh tmpfs at /tmp, /var/tmp,
 * /run and HOME given to uid 65534, the credentials and restored files written back, the CLI and app/ bound back);
 * makes that root read-only; pivots into it and detaches the old one; and execs the program given after it with cwd
 * app/, as uid and gid 65534, no groups, no capabilities and no new privileges. Returns the argv to put in front of
 * the program.
 */
function wrapper(plan, unshare) {
  const hostNs = readlinkSync("/proc/self/ns/mnt");
  const R = (p) => q(STAGE + p);
  const own = `${NOBODY}:${NOBODY}`;
  const L = [
    "set -u",
    `fail() { printf 'phase4-wrapper: %s\\n' "$*" >&2; exit 97; }`,
    // The wrapper's own commands come from the system folders, never from a PATH entry the isolation hides;
    // the program it execs gets the PATH it was given.
    `P0=$PATH; PATH=/usr/sbin:/usr/bin:/sbin:/bin`,
    `[ "$$" = 1 ] || fail "not PID 1 of a new pid namespace"`,
    `[ "$(readlink /proc/self/ns/mnt)" != ${q(hostNs)} ] || fail "not in a new mount namespace"`,
    `mount --make-rprivate / || fail "cannot make the mounts private"`,
    // Open everything that is about to be left behind; an open file survives the mounts over it.
    `exec 3< ${q(plan.cred)} || fail "cannot open the credentials"`,
  ];
  const restore = [...plan.restore.keys()];
  restore.forEach((p, i) => L.push(`exec ${4 + i}< ${q(plan.restore.get(p))} || fail ${q(`cannot open ${p}`)}`));
  if (plan.bindCli) L.push(`exec 8< ${q(plan.cli)} || fail "cannot open the CLI"`);
  L.push(`exec 9< ${q(plan.app)} || fail "cannot open app/"`);

  // The new root, and the system folders in it, read-only all the way down.
  L.push(`mount -t tmpfs -o mode=755 phase4-root ${q(STAGE)} || fail "cannot mount the new root"`);
  for (const e of plan.system) {
    L.push(e.link !== undefined
      ? `ln -s ${q(e.link)} ${R(e.path)} || fail ${q(`cannot link ${e.path}`)}`
      : `mkdir ${R(e.path)} && mount --rbind -o ro=recursive ${q(e.path)} ${R(e.path)} || fail ${q(`cannot bind ${e.path}`)}`);
  }
  L.push(
    `mkdir ${R("/dev")} && mount --bind /dev ${R("/dev")} && mount -o remount,bind,ro ${R("/dev")} || fail "cannot bind /dev"`,
    `if [ -d /dev/pts ]; then mount --bind /dev/pts ${R("/dev/pts")} && mount -o remount,bind,ro ${R("/dev/pts")} || fail "cannot bind /dev/pts"; fi`,
    `[ -d ${R("/dev/shm")} ] && mount -t tmpfs -o mode=1777 phase4-shm ${R("/dev/shm")} && chown ${own} ${R("/dev/shm")} || fail "cannot mount a fresh /dev/shm"`,
    `mkdir ${R("/proc")} && mount -t proc -o ro proc ${R("/proc")} || fail "cannot mount /proc"`,
  );
  for (const f of plan.fresh) {
    const mode = f === plan.home ? "700" : f === "/run" ? "755" : "1777";
    L.push(`mkdir -p ${R(f)} && mount -t tmpfs -o mode=${mode} phase4-fresh ${R(f)} && chown ${own} ${R(f)} || fail ${q(`cannot mount a fresh ${f}`)}`);
  }
  const claudeDir = join(plan.home, ".claude");
  const cred = join(claudeDir, ".credentials.json");
  L.push(
    `mkdir -m 700 ${R(claudeDir)} && chown ${own} ${R(claudeDir)} || fail "cannot create HOME/.claude"`,
    `(umask 077 && cat <&3 > ${R(cred)}) && chmod 600 ${R(cred)} && chown ${own} ${R(cred)} || fail "cannot write the credentials copy"`,
    "exec 3<&-",
  );
  // Restored files: the sign-in file first, so the folders made for it are uid 65534's, mode 700.
  const order = [...restore].sort((a, b) => Number(plan.secret.has(b)) - Number(plan.secret.has(a)));
  for (const p of order) {
    const fd = 4 + restore.indexOf(p);
    const s = plan.secret.has(p);
    for (const d of ancestors(p)) {
      L.push(`[ -d ${R(d)} ] || { mkdir -m ${s ? "700" : "755"} ${R(d)}${s ? ` && chown ${own} ${R(d)}` : ""}; } || fail ${q(`cannot create ${d}`)}`);
    }
    L.push(
      `(umask 077 && cat <&${fd} > ${R(p)}) && chmod ${s ? "600" : "644"} ${R(p)} && chown ${own} ${R(p)} `
        + `&& mount --bind ${R(p)} ${R(p)} && mount -o remount,bind,ro ${R(p)} || fail ${q(`cannot restore ${p}`)}`,
      `exec ${fd}<&-`,
    );
  }
  if (plan.bindCli) {
    L.push(
      `mkdir -p ${R(dirname(plan.cli))} && : > ${R(plan.cli)} && mount --no-canonicalize --bind /proc/self/fd/8 ${R(plan.cli)} `
        + `&& mount -o remount,bind,ro ${R(plan.cli)} || fail "cannot bind the CLI"`,
      "exec 8<&-",
    );
  }
  L.push(
    `mkdir -p ${R(plan.app)} && mount --no-canonicalize --bind /proc/self/fd/9 ${R(plan.app)} && chown -R ${own} ${R(plan.app)} || fail "cannot bind app/"`,
    "exec 9<&-",
    `mount -o remount,ro ${q(STAGE)} || fail "cannot make the new root read-only"`,
    `cd ${q(STAGE)} && pivot_root . . && umount -l . && cd / || fail "cannot pivot into the new root"`,
    // env and setpriv run as root: take them from the new root's read-only system folders by absolute path, so the
    // caller's PATH, given back to the program, can never pick them.
    `ENV=$(command -v env) && SETPRIV=$(command -v setpriv) || fail "no env or setpriv in the system folders"`,
    `case "$ENV" in /*) ;; *) fail "env is not an absolute path: $ENV" ;; esac`,
    `case "$SETPRIV" in /*) ;; *) fail "setpriv is not an absolute path: $SETPRIV" ;; esac`,
    `printf '%s\\n' ${q(WRAPPER_READY)} >&2`,
    `PATH=$P0`,
    `exec "$ENV" -u PWD -u OLDPWD -C ${q(plan.app)} "$SETPRIV" --reuid ${NOBODY} --regid ${NOBODY} --clear-groups `
      + `--bounding-set=-all --inh-caps=-all --no-new-privs -- "$@"`,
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
  const within = (p, r) => p === r || p.startsWith(r.endsWith("/") ? r : r + "/");

  if (process.cwd() !== c.app) bad(`the working folder is ${process.cwd()}, not ${c.app}`);
  for (const k of Object.keys(process.env)) if (!c.allowlist.includes(k)) bad(`the variable ${k} is set inside`);
  for (const p of c.mustNotExist) {
    if (exists(p)) bad(`${p} is visible inside`);
    if (exists("/proc/1/root" + p)) bad(`/proc/1/root${p} is visible inside`);
  }
  // The root is an allowlist: from /, every entry is a kept path or a folder on the way to one, and such a folder
  // holds nothing else (the fresh tmpfs folders included: they hold only the way to app/, the CLI or a restored file).
  const walk = (d) => {
    let es;
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { bad(`cannot list ${d}: ${e.code}`); return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (c.kept.includes(p)) continue;
      if (!c.kept.some((k) => within(k, p)) && !c.fresh.some((f) => within(f, p))) bad(`${p} is visible inside`);
      else if (e.isDirectory()) walk(p);
      else bad(`${p} is not a folder, but something kept lies under it`);
    }
  };
  walk("/");
  try { const es = fs.readdirSync("/dev/shm"); if (es.length) bad(`/dev/shm holds ${es.join(", ")}`); } catch (e) { bad(`cannot list /dev/shm: ${e.code}`); }
  try { if (fs.readFileSync(path.join(c.home, ".claude", ".credentials.json")).length === 0) bad("the credentials copy is empty"); } catch (e) { bad(`the credentials copy cannot be read: ${e.code}`); }
  // Read-only everywhere but app/ and the fresh tmpfs folders, each of which is a mount of its own.
  try {
    const unescape = (t) => t.replace(/\\([0-7]{3})/g, (_m, o) => String.fromCharCode(parseInt(o, 8)));
    const mounts = fs.readFileSync("/proc/self/mounts", "utf8").split("\n").filter(Boolean)
      .map((l) => { const f = l.split(" "); return { target: unescape(f[1]), options: (f[3] || "").split(",") }; });
    for (const m of mounts) {
      if (m.options.includes("rw") && !c.writable.includes(m.target)) bad(`${m.target} is mounted read-write inside`);
    }
    for (const w of c.writable) if (!mounts.some((m) => m.target === w && m.options.includes("rw"))) bad(`${w} is not a writable mount of its own inside`);
    if (!mounts.some((m) => m.target === "/" && m.options.includes("ro"))) bad("/ is not mounted read-only inside");
  } catch (e) { bad(`cannot read /proc/self/mounts: ${e.code}`); }
  for (const d of c.noWrite) {
    const p = path.join(d, `.phase4-probe-${c.token}`);
    try { fs.writeFileSync(p, "probe", { flag: "wx" }); bad(`a file could be written in ${d}`); fs.rmSync(p, { force: true }); } catch (e) { if (e.code !== "EROFS" && e.code !== "EACCES") bad(`writing in ${d}: expected a refusal, got ${e.code}`); }
  }
  try { fs.closeSync(fs.openSync(c.cli, "a")); bad(`the CLI ${c.cli} is writable inside`); } catch (e) { if (e.code !== "EROFS" && e.code !== "EACCES") bad(`the CLI ${c.cli}: expected a refusal, got ${e.code}`); }
  for (const d of c.scratch) {
    try { fs.writeFileSync(path.join(d, c.token), "probe"); } catch (e) { bad(`${d} is not writable inside: ${e.code}`); }
  }
  // /proc shows only the namespace: the runner's own process is not there.
  try { if (fs.readFileSync(`/proc/${c.hostPid}/cmdline`, "utf8") === c.hostCmdline) bad(`/proc shows a host process (${c.hostPid})`); } catch { /* not there */ }
  try {
    const st = Object.fromEntries(fs.readFileSync("/proc/self/status", "utf8").split("\n").map((l) => { const i = l.indexOf(":"); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
    for (const k of ["CapEff", "CapPrm", "CapBnd"]) if (!/^0+$/.test(st[k] || "")) bad(`${k} is ${st[k]}, not 0`);
    if (st.NoNewPrivs !== "1") bad("no_new_privs is not set");
    for (const k of ["Uid", "Gid"]) if ((st[k] || "").split(/\s+/).some((v) => v !== String(c.uid))) bad(`${k} is ${st[k]}, not ${c.uid} throughout`);
    if ((st.Groups || "") !== "") bad(`supplementary groups are set: ${st.Groups}`);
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

/** What is kept whole inside: the system entries, /dev, /proc, app/, the credentials copy, restored files, the CLI. */
function keptPaths(plan) {
  return [...plan.system.map((e) => e.path), "/dev", "/proc", plan.app, join(plan.home, ".claude", ".credentials.json"),
    ...plan.restore.keys(), ...(plan.bindCli ? [plan.cli] : [])];
}

/**
 * What must not be visible inside, read on the host: the repo, the stepper, the host markers, the host's top-level
 * entries and the entries of the folders the isolation leaves out or replaces (up to 200 each), except the folders on
 * the way to what is kept.
 */
function forbiddenPaths(plan, s, markers) {
  const keep = keptPaths(plan);
  const onTheWay = (p) => keep.some((k) => inside(k, p) || inside(p, k));
  const out = [REPO, join(REPO, "package.json"), s.stepperDir, ...markers];
  const list = (d) => { try { return readdirSync(d).slice(0, 200).map((e) => join(d, e)); } catch { return []; } };
  for (const d of ["/", "/home/claude", "/mnt", "/run", "/dev/shm", "/var", ...plan.fresh, plan.runsRoot, REPO, s.stepperDir]) out.push(...list(d));
  for (const p of list(join(plan.home, ".claude"))) out.push(p);
  return [...new Set(out)].filter((p) => !onTheWay(p) && !plan.fresh.includes(p) && p !== "/var" && p !== "/dev/shm");
}

/** Runs the probe in the wrapper; resolves with { ok, reason }. */
async function runProbe(plan, s) {
  const token = `phase4-probe-${process.pid}-${Date.now()}`;
  const scratch = ["/var/tmp", "/dev/shm"];
  const markers = ["/tmp", ...scratch].filter((d) => existsSync(d)).map((d) => join(d, `${token}-host`));
  const leftBehind = scratch.map((d) => join(d, token));
  try {
    for (const m of markers) writeFileSync(m, "a host marker");
    const kept = keptPaths(plan);
    const cfg = {
      app: plan.app, home: plan.home, kept, fresh: plan.fresh, token, scratch, uid: NOBODY,
      writable: [plan.app, "/dev/shm", ...plan.fresh],
      noWrite: ["/", ...plan.system.filter((e) => e.real).map((e) => e.path).filter((p) => ["/usr", "/etc", "/opt"].includes(p))],
      mustNotExist: forbiddenPaths(plan, s, markers), umount: [plan.home, "/tmp"],
      hostPid: process.pid, hostCmdline: readFileSync("/proc/self/cmdline", "utf8"),
      cli: plan.cli, caFiles: CA_VARS.map((v) => process.env[v]).filter(Boolean), readOnly: [...plan.restore.keys()],
      signIn: [...plan.secret], allowlist: ENV_ALLOWLIST, probeUrl: s.probeUrl, tlsTimeoutMs: TLS_TIMEOUT_MS,
    };
    const argv = [...wrapper(plan, s.unshare), process.execPath, "-e", `(${probeMain})()`, JSON.stringify(cfg)];
    const r = await spawnGroup(argv[0], argv.slice(1), { cwd: plan.app, env: childEnv(), timeoutMs: PROBE_TIMEOUT_MS });
    // A file the probe wrote in /var/tmp or /dev/shm must not be on the host afterwards.
    const onHost = leftBehind.filter((p) => existsSync(p));
    if (r.spawnError) return { ok: false, reason: `the wrapper could not start (${s.unshare}): ${r.spawnError}` };
    const w = splitWrapper(r.stderr);
    if (!w.ready) return { ok: false, reason: `the wrapper could not be set up (${s.unshare}, exit ${r.exitCode}): ${lastLines(w.rest, 5).trim() || "no output"}` };
    if (r.timedOut) return { ok: false, reason: `the probe did not finish in ${PROBE_TIMEOUT_MS / 1000} s` };
    const lines = r.stdout.split("\n").filter((l) => l.startsWith("probe: "));
    const problems = [...lines.filter((l) => l !== PROBE_OK).map((l) => l.slice("probe: ".length)),
      ...onHost.map((p) => `${p}, written inside, is on the host afterwards`)];
    if (r.exitCode === 0 && lines.includes(PROBE_OK) && problems.length === 0) return { ok: true, reason: "" };
    return { ok: false, reason: `the isolation probe failed: ${problems.join("; ") || `exit ${r.exitCode}: ${lastLines(w.rest, 5).trim()}`}` };
  } finally {
    for (const p of [...markers, ...leftBehind]) rmSync(p, { force: true });
  }
}

// ---------- The CLI call ----------

function cliArgs({ prompt, modelId, cap, maxTurns = MAX_TURNS, python = false }) {
  return [
    "-p", prompt, "--model", modelId, "--output-format", "json", "--max-turns", String(maxTurns),
    "--max-budget-usd", String(cap), "--permission-mode", "dontAsk", "--tools", TOOLS, "--settings", SETTINGS,
    "--setting-sources", "", "--strict-mcp-config", "--allowedTools", ...ALLOWED_TOOLS,
    ...(python ? PYTHON_TOOLS : []),
  ];
}

/**
 * Whether the last non-empty line of stdout parses as a JSON object. The CLI's result is its last line; a forged line
 * and then a fragment with no newline would spoil it and leave the forged one as the last that parses.
 */
function endsWithJsonObject(stdout) {
  const text = String(stdout).trimEnd();
  const last = text.slice(text.lastIndexOf("\n") + 1).trim();
  try {
    const v = JSON.parse(last);
    return v !== null && typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
}

/** Runs the CLI in the wrapper; the result of runClaude plus `started` (the wrapper reached its exec). */
async function callCli(plan, s, { prompt, modelId, cap, minutes, maxTurns, python = false }) {
  // A Python target's pip trusts the same CA file as everything else in the isolation (SSL_CERT_FILE, put back there).
  const env = python && process.env.SSL_CERT_FILE ? { ...childEnv(), PIP_CERT: process.env.SSL_CERT_FILE } : childEnv();
  const r = await runClaude({
    args: cliArgs({ prompt, modelId, cap, maxTurns, python }), cwd: plan.app, env, timeoutMs: minutes * 60_000, cap,
    wrapper: wrapper(plan, s.unshare), claude: plan.cli,
  });
  const w = splitWrapper(r.stderr);
  // spec.md § Interfaces, "Cost of a run": a plain CLI that exited non-zero or was ended by a signal counts at its
  // per-call cap, whatever JSON it printed (an agent's command could have written that JSON); the budget stop, exit 1
  // with subtype error_max_budget_usd, keeps the CLI's own cost. Tokens and turns are still read from the JSON. So does
  // a call whose last non-empty stdout line is not a JSON object: the cost read from an earlier line may be forged.
  const budgetStop = r.exitCode === 1 && r.subtype === "error_max_budget_usd";
  const clean = !r.timedOut && r.signal == null && (r.exitCode === 0 || budgetStop) && endsWithJsonObject(r.stdout);
  const cost = clean ? { costUsd: r.costUsd, costEstimated: r.costEstimated } : { costUsd: cap, costEstimated: true };
  return { ...r, ...cost, started: w.ready && !r.spawnError, stderrTail: lastLines(w.rest, 20) };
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
  const stack = target ? targetStack(target) : null;
  return {
    requests: target ? read("targets", target, "requests.md") : "",
    house: stack ? stack.house : read("trial", "phase4", "HOUSE-STACK.md"),
    kitNote: stack?.kitNote ?? "",
    python: stack?.backend === "python",
    contract: read("trial", "phase4", "UI-CONTRACT.md"),
    tarball: tgz.bytes,
    tarballName: PFU_TARBALL_NAME,
  };
}

function plainPrompt({ requests, house, contract, tarballName, kitNote = "" }) {
  return `${requests.trim()}

---

The two documents below say how this app must be built and how it is checked. Follow both.

${house.trim()}
${kitNote ? `\n${kitNote.trim()}\n` : ""}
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
  // The cell must really lie in PHASE4_RUNS: a symlinked plain/ or <target>/ would have makeCell delete and write
  // outside it. Checked on the cell before anything is deleted, and on app/ once it exists.
  const runsNow = realpathSync(s.runs);
  const leaves = (p, real) => usage(`refusing the cell ${p}: its real path ${real} does not lie inside PHASE4_RUNS (${runsNow})`);
  const cellPath = join(s.runs, "plain", target, model);
  if (!inside(realPathOf(cellPath), runsNow)) leaves(cellPath, realPathOf(cellPath));
  const { cell, app } = makeCell(s.runs, target, model, inputs, prompt);
  if (!inside(realpathSync(app), runsNow)) leaves(app, realpathSync(app));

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
    const r = await callCli(plan, s, { prompt, modelId, cap, minutes: s.minutes, python: inputs.python });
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
  if (run.status !== "ok" && run.reason) console.error(printable(run.reason));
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
    console.log(`isolation: failed: ${printable(r.reason)}`);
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
    console.log(`smoke: failed: ${made ? "" : `no ${SMOKE_FILE}; `}${r.costEstimated ? "no cost in the JSON; " : ""}${o.status} ${printable(o.reason)}`);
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
