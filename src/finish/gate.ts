// The finish gate (implementation-plan WP2.1): start the built app, run its stepper workflows, look at it in its own
// kit and theme, and report what is wrong and who can fix it.
//
//   node dist/finish/gate.js <appDir> [--viewports desktop,phone] [--profiles default,long] [--json]
//        [--spec <spec.json>] [--out <dir>] [--no-workflows] [--no-screenshots]
//
// Exit 0 when nothing failed, 6 with the failures (spec-owned ones carry a hint and a book chapter), 2 when the gate
// could not run (not a generated app, the stepper or the browser missing). The Phase 2 trial runner calls finishGate()
// (index.ts) instead, and sends back the spec-owned failures only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ClassifyContext } from "./classify";
import { type FinishReport } from "./report";
import { runWorkflows, type WorkflowOptions } from "./run-workflows";
import { PROFILES, takeScreenshots, VIEWPORTS, type Profile, type ShotsOptions, type Viewport } from "./screenshots";
import { appKind } from "./start-app";

export interface GateOptions {
  viewports?: readonly Viewport[];
  profiles?: readonly Profile[];
  /** Evidence goes here (PNGs, probes, the report). Default <appDir>/../finish-<appname>, never inside the app (the layout check would call it stray). */
  outDir?: string;
  /** The spec the app was generated from (parsed): lets the classifier see maxLength and title instead of guessing from the samples. */
  spec?: ClassifyContext["spec"];
  stepperDir?: string;
  python?: string;
  browser?: string;
  /** Which gate run this is: 1 for the first, 2 after the first fix round. */
  round?: number;
  skipWorkflows?: boolean;
  skipScreenshots?: boolean;
  /** Test seams. */
  workflows?: WorkflowOptions;
  shots?: Partial<ShotsOptions>;
}

/** The default evidence folder: beside the app, so that nothing lands in a folder the generator owns. */
export function defaultOutDir(appDir: string): string {
  const abs = resolve(appDir);
  return join(abs, "..", `finish-${abs.split("/").pop()}`);
}

export async function runGate(appDir: string, opts: GateOptions = {}): Promise<FinishReport> {
  const app = resolve(appDir);
  appKind(app);   // refuses a folder that is not a generated app
  const outDir = resolve(opts.outDir ?? defaultOutDir(app));
  mkdirSync(outDir, { recursive: true });
  const failures: FinishReport["failures"] = [];
  const common = { ...(opts.stepperDir ? { stepperDir: opts.stepperDir } : {}), ...(opts.python ? { python: opts.python } : {}), ...(opts.browser ? { browser: opts.browser } : {}) };
  if (!opts.skipWorkflows) failures.push(...(await runWorkflows(app, { ...common, ...opts.workflows })).failures);
  if (!opts.skipScreenshots) {
    const shots = await takeScreenshots(app, {
      outDir, ...common, ...(opts.viewports ? { viewports: opts.viewports } : {}), ...(opts.profiles ? { profiles: opts.profiles } : {}),
      ...(opts.spec ? { ctx: { spec: opts.spec } } : {}), ...opts.shots,
    });
    failures.push(...shots.failures);
  }
  const report: FinishReport = { ok: failures.length === 0, rounds: opts.round ?? 1, failures };
  writeFileSync(join(outDir, `report.${report.rounds}.json`), JSON.stringify(report, null, 2) + "\n");
  return report;
}

// ---------- The command ----------

function parseArgs(argv: string[]): { app: string; json: boolean; spec?: string; opts: GateOptions } | string {
  const opts: GateOptions = {};
  let app: string | undefined;
  let json = false;
  let spec: string | undefined;
  const list = <T extends string>(v: string | undefined, allowed: readonly T[], flag: string): T[] | string => {
    const xs = (v ?? "").split(",").filter(Boolean);
    const bad = xs.find((x) => !(allowed as readonly string[]).includes(x));
    return !xs.length || bad ? `${flag} takes a comma separated list of ${allowed.join(", ")}` : (xs as T[]);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string | undefined => argv[++i];
    if (a === "--json") json = true;
    else if (a === "--no-workflows") opts.skipWorkflows = true;
    else if (a === "--no-screenshots") opts.skipScreenshots = true;
    else if (a === "--viewports" || a === "--profiles") {
      const r = a === "--viewports" ? list(value(), VIEWPORTS, a) : list(value(), PROFILES, a);
      if (typeof r === "string") return r;
      if (a === "--viewports") opts.viewports = r as Viewport[];
      else opts.profiles = r as Profile[];
    } else if (a === "--out") opts.outDir = value();
    else if (a === "--spec") spec = value();
    else if (a.startsWith("-")) return `unknown option ${a}`;
    else if (app === undefined) app = a;
    else return `unexpected argument ${a}`;
  }
  if (!app) return "missing <appDir>";
  return { app, json, ...(spec ? { spec } : {}), opts };
}

const USAGE = "usage: node dist/finish/gate.js <appDir> [--viewports desktop,phone] [--profiles default,long] [--json] [--spec <spec.json>] [--out <dir>] [--no-workflows] [--no-screenshots]";

async function main(argv: string[]): Promise<number> {
  const { finishGate } = await import("./index");
  const p = parseArgs(argv);
  if (typeof p === "string") {
    console.error(`${p}\n${USAGE}`);
    return 2;
  }
  if (p.spec) {
    try {
      p.opts.spec = JSON.parse(readFileSync(p.spec, "utf8")) as ClassifyContext["spec"];
    } catch (e) {
      console.error(`--spec ${p.spec}: ${(e as Error).message}`);
      return 2;
    }
  }
  const r = await finishGate(p.app, p.opts);
  if (p.json) console.log(JSON.stringify(r.report ?? { ok: false, rounds: 0, failures: [], error: r.lines }, null, 2));
  else for (const l of r.lines ?? []) console.log(l);
  return r.ok ? 0 : (r.exit ?? 6);
}

if (require.main === module) {
  const { killAllApps } = require("./start-app") as typeof import("./start-app");
  for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
    process.on(sig, () => { killAllApps(); process.exit(code); });
  }
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { console.error(`finish gate: ${e instanceof Error ? e.stack : e}`); process.exitCode = 2; },
  );
}
