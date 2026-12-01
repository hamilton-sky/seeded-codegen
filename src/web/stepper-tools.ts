// The one place that talks to the stepper's CLI outside a run: `validate --json` and `book`, each in a throw-away
// mkdtemp copy of STEPPER_DIR (without .git, __pycache__ and stepper/reports) with a site's poms/ and stepper/
// copied in, removed in every case. trial/stepper.mjs uses it for its validate and book subcommands, and `run`
// validates in its own install with validateIn().
import { spawn, type ChildProcess } from "node:child_process";
import { constants, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

export const DEFAULT_STEPPER_DIR = "/home/claude/playwright-stepper-framework";
export const DEFAULT_PYTHON = "/home/claude/.stepper-venv/bin/python";
/** The stepper's http domain: a checkout without it is older than playwright-stepper-framework main 491814f. */
export const HTTP_DOMAIN = join("stepper", "domains", "http", "register.py");
const CALL_MS = 5 * 60_000;
const TAIL_LINES = 10;

/** One issue as the stepper's validator reports it. */
export interface Issue {
  path: string;
  code: string;
  message: string;
  severity: string;
  fix?: string;
  see?: string;
  did_you_mean?: unknown;
}

export interface WorkflowReport {
  path: string;
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
}

/** The stepper could not be run, or did not answer as it documents. */
export class StepperUnavailable extends Error {
  override name = "StepperUnavailable";
}

/** The book has no such chapter; the message is the stepper's, with its suggestion. */
export class UnknownChapter extends Error {
  override name = "UnknownChapter";
}

interface Where {
  /** A folder holding poms/ and/or stepper/ to copy in (a rendered stepper-site/); none: the checkout as it is. */
  siteDir?: string;
  stepperDir?: string;
  python?: string;
}

// ── Children and copies, undone on process exit ───────────────────────────────

const liveCopies = new Set<string>();
const liveChildren = new Set<ChildProcess>();
let exitHooked = false;

/** On exit (a signal handler calling process.exit included): stop what still runs and remove what is still copied. */
function hookExit(): void {
  if (exitHooked) return;
  exitHooked = true;
  process.on("exit", () => {
    for (const proc of liveChildren) proc.kill("SIGKILL");
    for (const copy of liveCopies) rmSync(copy, { recursive: true, force: true });
  });
}

const lastLines = (text: string): string => {
  const ls = text.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  return ls.length ? ls.slice(-TAIL_LINES).map((l) => `  ${l}`).join("\n") : "  (no output)";
};

interface Answer { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; timedOut: boolean }

/** `python stepper/main.py <args>` in cwd. Rejects with StepperUnavailable when it cannot start. */
function call(python: string, args: string[], cwd: string, what: string): Promise<Answer> {
  hookExit();
  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.NODE_TEST_CONTEXT;
  return new Promise((done, fail) => {
    let stdout = "";
    let stderr = "";
    const proc = spawn(python, ["stepper/main.py", ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    liveChildren.add(proc);
    proc.stdout.on("data", (d) => { stdout += d; });
    proc.stderr.on("data", (d) => { stderr += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; proc.kill("SIGKILL"); }, CALL_MS);
    proc.on("error", (e) => {
      clearTimeout(timer);
      liveChildren.delete(proc);
      fail(new StepperUnavailable(`could not run \`${what}\` in ${cwd}: ${e.message}`));
    });
    proc.on("close", (code, signal) => {
      clearTimeout(timer);
      liveChildren.delete(proc);
      done({ code, signal, stdout, stderr, timedOut });
    });
  });
}

const how = (a: Answer) => (a.timedOut ? `timed out after ${CALL_MS / 60_000} minutes` : a.signal ? `was killed (${a.signal})` : `exited ${a.code}`);

// ── The copy ──────────────────────────────────────────────────────────────────

/** True when p is a folder (not a symlink to one). */
const isDir = (p: string): boolean => {
  try { return lstatSync(p).isDirectory(); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR") return false;
    throw e;
  }
};

/** Every regular file under dir, relative to base. Refuses symlinks and anything else; skips bytecode. */
function filesUnder(dir: string, base: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.name === "__pycache__" || entry.name.endsWith(".pyc")) continue;
    if (entry.isSymbolicLink()) throw new Error(`${full} is a symlink; a site is copied as regular files only`);
    if (entry.isDirectory()) found.push(...filesUnder(full, base));
    else if (entry.isFile()) found.push(relative(base, full));
    else throw new Error(`${full} is not a regular file`);
  }
  return found;
}

/** The site's files to copy in, relative to siteDir; throws when it is not a site. */
function siteFiles(siteDir: string): string[] {
  if (!isDir(siteDir)) throw new Error(`${siteDir} is not a folder`);
  const parts = ["poms", "stepper"].filter((p) => isDir(join(siteDir, p)));
  if (!parts.length) throw new Error(`${siteDir} has neither poms/ nor stepper/ to install`);
  return parts.flatMap((p) => filesUnder(join(siteDir, p), siteDir));
}

/** Throws StepperUnavailable when stepperDir is not a checkout on main 491814f or later. */
export function checkCheckout(stepperDir: string): void {
  if (!isDir(stepperDir)) throw new StepperUnavailable(`STEPPER_DIR ${stepperDir} is not a folder`);
  if (!existsSync(join(stepperDir, HTTP_DOMAIN))) {
    throw new StepperUnavailable(`${stepperDir} has no ${HTTP_DOMAIN}: the workflows need the stepper's http domain, `
      + "so update the checkout to playwright-stepper-framework main 491814f or later");
  }
}

/** A fresh mkdtemp copy of stepperDir with the site copied in; the caller removes it with dropCopy(). */
function makeCopy(stepperDir: string, siteDir: string | undefined): string {
  checkCheckout(stepperDir);
  const files = siteDir === undefined ? [] : siteFiles(siteDir);
  hookExit();
  const copy = mkdtempSync(join(tmpdir(), "stepper-tools-"));
  liveCopies.add(copy);
  try {
    const reports = join(stepperDir, "stepper", "reports");
    cpSync(stepperDir, copy, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (src) => basename(src) !== ".git" && basename(src) !== "__pycache__" && resolve(src) !== reports,
    });
    for (const rel of files) {
      const dest = join(copy, rel);
      if (existsSync(dest)) throw new Error(`the site's ${rel} is already in ${stepperDir}; a site must not replace the stepper's files`);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(siteDir!, rel), dest, constants.COPYFILE_EXCL);
    }
  } catch (e) {
    dropCopy(copy);
    throw e;
  }
  return copy;
}

function dropCopy(copy: string): void {
  rmSync(copy, { recursive: true, force: true });
  liveCopies.delete(copy);
}

async function inCopy<T>(where: Where, fn: (dir: string, python: string) => Promise<T>): Promise<T> {
  const stepperDir = resolve(where.stepperDir ?? process.env.STEPPER_DIR ?? DEFAULT_STEPPER_DIR);
  const python = where.python ?? process.env.STEPPER_PYTHON ?? DEFAULT_PYTHON;
  const copy = makeCopy(stepperDir, where.siteDir === undefined ? undefined : resolve(where.siteDir));
  try {
    return await fn(copy, python);
  } finally {
    dropCopy(copy);
  }
}

// ── validate ──────────────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function issues(raw: unknown, what: string): Issue[] {
  if (!Array.isArray(raw)) throw new Error(`${what} is not a list`);
  return raw.map((i, n) => {
    if (!isObject(i) || typeof i.path !== "string" || typeof i.code !== "string" || typeof i.message !== "string") {
      throw new Error(`${what}[${n}] is not an issue with a path, a code and a message`);
    }
    const issue: Issue = { path: i.path, code: i.code, message: i.message, severity: typeof i.severity === "string" ? i.severity : "" };
    if (typeof i.fix === "string") issue.fix = i.fix;
    if (typeof i.see === "string") issue.see = i.see;
    if (i.did_you_mean !== undefined) issue.did_you_mean = i.did_you_mean;
    return issue;
  });
}

function report(raw: unknown, path: string): WorkflowReport {
  if (!isObject(raw) || typeof raw.ok !== "boolean") throw new Error(`the report for ${path} has no ok`);
  return { path, ok: raw.ok, errors: issues(raw.errors, `${path} errors`), warnings: issues(raw.warnings, `${path} warnings`) };
}

/**
 * The reports in `validate --json`'s stdout, one per path in the order given (a path given twice gets its report
 * twice). The stepper prints one report for one path and a map keyed by path for several. Throws when the output is
 * not that.
 */
export function parseValidateJson(stdout: string, paths: string[]): WorkflowReport[] {
  const unique = [...new Set(paths)];
  let data: unknown;
  try { data = JSON.parse(stdout); } catch (e) { throw new Error(`its output is not JSON (${(e as Error).message})`); }
  const byPath = new Map<string, WorkflowReport>();
  if (unique.length === 1) byPath.set(unique[0]!, report(data, unique[0]!));
  else {
    if (!isObject(data)) throw new Error("its output is not a map of reports by path");
    for (const p of unique) {
      if (!Object.hasOwn(data, p)) throw new Error(`its output has no report for ${p}`);
      byPath.set(p, report(data[p], p));
    }
  }
  return paths.map((p) => byPath.get(p)!);
}

/**
 * `python stepper/main.py validate --json <workflows>` in stepperDir as it is (no copy): what `run` uses in its own
 * install. Workflows are made absolute and must be files.
 */
export async function validateIn(stepperDir: string, workflows: string[], python: string): Promise<WorkflowReport[]> {
  if (!workflows.length) throw new Error("no workflow to validate");
  const paths = workflows.map((w) => resolve(w));
  for (const p of paths) if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`${p} is not a file`);
  const unique = [...new Set(paths)];
  const args = ["validate", "--json", ...unique];
  const what = `${python} stepper/main.py ${args.join(" ")}`;
  const a = await call(python, args, stepperDir, what);
  const fail = (why: string) => new StepperUnavailable(`\`${what}\` (in ${stepperDir}) ${how(a)} and ${why}; its last output:\n`
    + lastLines(`${a.stdout}\n${a.stderr}`));
  if (a.timedOut || a.signal || (a.code !== 0 && a.code !== 1)) throw fail("gave no report");
  let reports: WorkflowReport[];
  try { reports = parseValidateJson(a.stdout, paths); } catch (e) { throw fail((e as Error).message); }
  if ((a.code === 1) !== reports.some((r) => !r.ok)) throw fail("its exit code disagrees with its reports");
  return reports;
}

/** Validates each workflow with the stepper's own `validate --json`, the site installed in a throw-away copy. */
export async function validateWorkflows(o: Where & { workflows: string[] }): Promise<{ reports: WorkflowReport[] }> {
  const paths = o.workflows.map((w) => resolve(w));
  if (!paths.length) throw new Error("no workflow to validate");
  for (const p of paths) if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`${p} is not a file`);
  return { reports: await inCopy(o, (dir, python) => validateIn(dir, paths, python)) };
}

// ── book ──────────────────────────────────────────────────────────────────────

/** Each chapter of the stepper's book, read with `stepper/main.py book <chapter>`, the site installed in a copy. */
export async function readBook(o: Where & { chapters: string[] }): Promise<{ chapter: string; text: string }[]> {
  if (!o.chapters.length) throw new Error("no chapter to read");
  for (const c of o.chapters) {
    if (!c.trim() || c.startsWith("-")) throw new Error(`${JSON.stringify(c)} is not a chapter name`);
  }
  return inCopy(o, async (dir, python) => {
    const out: { chapter: string; text: string }[] = [];
    for (const chapter of o.chapters) {
      const what = `${python} stepper/main.py book ${chapter}`;
      const a = await call(python, ["book", chapter], dir, what);
      const unknown = /^error: (no chapter .*)$/m.exec(a.stderr);
      if (a.code === 1 && !a.timedOut && unknown) throw new UnknownChapter(unknown[1]!);
      const text = a.stdout.replace(/\n+$/, "");
      if (a.code !== 0 || a.timedOut || a.signal || !text) {
        throw new StepperUnavailable(`\`${what}\` (in ${dir}) ${how(a)}${a.code === 0 && !text ? " and printed nothing" : ""}; `
          + `its last output:\n${lastLines(`${a.stdout}\n${a.stderr}`)}`);
      }
      out.push({ chapter, text });
    }
    return out;
  });
}
