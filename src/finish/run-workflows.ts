// The app's own stepper workflows: the generated smoke workflow and every spec `checks` workflow
// (stepper-site/stepper/sites/<name>/workflows/<name>_smoke.json and <name>_check_<check>.json), run through
// trial/stepper.mjs `run --sandbox` with healing off. That script installs the site in a throw-away copy of the stepper,
// starts the app once per workflow, runs it with `--heal 0` and judges the stepper's CI summary; this module turns its
// verdicts into Failures with the step that failed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawnCapture, type Capture, type Runner } from "./exec";
import { classifyWorkflow, type WorkflowFailure } from "./classify";
import type { Failure } from "./report";

/** This repository's root, from dist/finish/. */
export const REPO_ROOT = resolve(__dirname, "..", "..");

/** The gate could not run at all (a missing tool, bad input): reported as exit 2, not as a failure of the app. */
export class GateSetupError extends Error {
  override name = "GateSetupError";
}

export interface WorkflowFile { path: string; stem: string; role: "smoke" | "check"; site: string }

/** The app's smoke workflow, then its check workflows, by name. */
export function findWorkflows(appDir: string): WorkflowFile[] {
  const sites = join(appDir, "stepper-site", "stepper", "sites");
  if (!existsSync(sites)) return [];
  const out: WorkflowFile[] = [];
  for (const site of readdirSync(sites, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const dir = join(sites, site, "workflows");
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).sort()) {
      const m = /^(.+)\.json$/.exec(f);
      if (!m) continue;
      const stem = m[1]!;
      if (stem === `${site}_smoke`) out.push({ path: join(dir, f), stem, role: "smoke", site });
      else if (stem.startsWith(`${site}_check_`)) out.push({ path: join(dir, f), stem, role: "check", site });
    }
  }
  return out.sort((a, b) => (a.role === b.role ? a.stem.localeCompare(b.stem) : a.role === "smoke" ? -1 : 1));
}

export interface WorkflowOptions {
  /** The stepper checkout (trial/stepper.mjs reads STEPPER_DIR). */
  stepperDir?: string;
  python?: string;
  browser?: string;
  /** trial/stepper.mjs. */
  stepperScript?: string;
  /** Where that script leaves each workflow's CI summary (<NN>-<stem>.json). Default: out/stepper-run/ beside the script. */
  ciDir?: string;
  timeoutMs?: number;
  run?: Runner;
}

export interface WorkflowResult { ran: number; passed: number; failures: Failure[] }

interface CiStep { description?: string; action?: string; status?: string; error?: string | null }

/** The first step of a CI summary that did not pass, as the classifier takes it. */
function firstBad(ciFile: string): WorkflowFailure["step"] | undefined {
  if (!existsSync(ciFile)) return undefined;
  try {
    const steps = (JSON.parse(readFileSync(ciFile, "utf8")) as { steps?: CiStep[] }).steps ?? [];
    const at = steps.findIndex((s) => s?.status !== "passed");
    const s = steps[at];
    if (!s) return undefined;
    return { index: at + 1, description: String(s.description ?? "").split("\n")[0]!, action: String(s.action ?? ""), error: s.error ?? null };
  } catch {
    return undefined;
  }
}

/** The verdict lines trial/stepper.mjs prints: `<stem>: passed`, `<stem>: failed (<why>)`, and `<stem>: invalid` with its indented issues. */
export function parseVerdicts(output: string): { passed: string[]; failed: Map<string, string>; invalid: Map<string, string[]> } {
  const passed: string[] = [];
  const failed = new Map<string, string>();
  const invalid = new Map<string, string[]>();
  let current: string | null = null;
  for (const line of output.split("\n")) {
    let m: RegExpExecArray | null;
    if ((m = /^(\S+): passed$/.exec(line))) { passed.push(m[1]!); current = null; }
    else if ((m = /^(\S+): failed \((.*)\)$/.exec(line))) { failed.set(m[1]!, m[2]!); current = null; }
    else if ((m = /^(\S+): invalid$/.exec(line))) { current = m[1]!; invalid.set(current, []); }
    else if (current && /^\s+\S/.test(line)) invalid.get(current)!.push(line.trim());
    else current = null;
  }
  return { passed, failed, invalid };
}

export async function runWorkflows(appDir: string, opts: WorkflowOptions = {}): Promise<WorkflowResult> {
  const files = findWorkflows(appDir);
  if (!files.length) return { ran: 0, passed: 0, failures: [] };
  const script = opts.stepperScript ?? join(REPO_ROOT, "trial", "stepper.mjs");
  const run: Runner = opts.run ?? spawnCapture;
  const timeoutMs = opts.timeoutMs ?? 30 * 60_000;
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (opts.stepperDir) env.STEPPER_DIR = opts.stepperDir;
  if (opts.python) env.STEPPER_PYTHON = opts.python;
  if (opts.browser) env.BROWSER_EXECUTABLE_PATH = opts.browser;
  const r: Capture = await run(process.execPath, [script, "run", "--sandbox", resolve(appDir), ...files.map((f) => f.path)], { cwd: REPO_ROOT, env, timeoutMs });
  const ciDir = opts.ciDir ?? join(resolve(script, ".."), "..", "out", "stepper-run");
  const v = parseVerdicts(r.output);
  const failures: Failure[] = [];
  const answered = v.passed.length + v.failed.size + v.invalid.size;
  if (r.timedOut) {
    failures.push({ kind: "boot", owner: "generator", message: `the stepper workflows did not finish within ${timeoutMs / 60_000} minutes` });
  } else if (answered === 0) {
    // Exit 2 or a crash with no verdict at all: the stepper or its checkout is not usable here. Not the app's failure.
    throw new GateSetupError(`trial/stepper.mjs run gave no verdict (exit ${r.code}):\n${r.output.trimEnd().split("\n").slice(-12).join("\n")}`);
  }
  files.forEach((f, i) => {
    const base = { role: f.role, stem: f.stem, site: f.site } as const;
    const issues = v.invalid.get(f.stem);
    if (issues) {
      failures.push(classifyWorkflow({ ...base, why: `it does not validate on the stepper: ${issues.slice(0, 3).join("; ")}` }));
      return;
    }
    const why = v.failed.get(f.stem);
    if (why === undefined) return;
    const ci = join(ciDir, `${String(i + 1).padStart(2, "0")}-${basename(f.path).replace(/\.json$/, "")}.json`);
    const step = firstBad(ci);
    failures.push(classifyWorkflow({ ...base, ...(step ? { step } : {}), why }));
  });
  return { ran: files.length, passed: v.passed.length, failures };
}
