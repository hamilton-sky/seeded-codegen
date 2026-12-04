// The app's own look, in its own kit and theme: light and dark at each viewport with the ordinary and the long sample
// profile, every page probed by assets/layout-probes.js (tools/screenshots.py --probes). One fresh app per
// (profile, viewport) run, because the sample rows are created over HTTP and a second run against the same in-memory
// database would collide on the unique fields; each run takes light and dark in one go.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { KIT_IDS } from "../http/ui-options";
import { classifyProbes, type ClassifyContext, type ProbeViolation } from "./classify";
import { spawnCapture, type Runner } from "./exec";
import type { Failure } from "./report";
import { GateSetupError, REPO_ROOT } from "./run-workflows";
import { startApp, type StartedApp, type StartOptions } from "./start-app";

export type Viewport = "desktop" | "phone";
export type Profile = "default" | "long";
export const VIEWPORTS: readonly Viewport[] = ["desktop", "phone"];
export const PROFILES: readonly Profile[] = ["default", "long"];

export interface ShotsOptions {
  viewports?: readonly Viewport[];
  profiles?: readonly Profile[];
  /** Where the PNGs and probe files go: <outDir>/shots/<profile>/<viewport>/ and <outDir>/probes/. */
  outDir: string;
  python?: string;
  browser?: string;
  /** The classifier's knowledge of the app (samples are read from ui-pages.json when absent). */
  ctx?: ClassifyContext;
  timeoutMs?: number;
  run?: Runner;
  start?: (appDir: string, o?: StartOptions) => Promise<StartedApp>;
  script?: string;
}

export interface ShotsResult { shots: number; violations: ProbeViolation[]; failures: Failure[]; runs: number }

/** `<kit>/<theme>` of the app: the kit its UI imports and the theme id it was built with; "app" when neither can be read. */
export function cellLabel(appDir: string): string {
  let theme = "";
  let kit = "";
  try {
    theme = /"id":\s*"([^"]+)"/.exec(readFileSync(join(appDir, "src/web/ui/theme.ts"), "utf8"))?.[1] ?? "";
    const index = readFileSync(join(appDir, "src/web/ui/index.tsx"), "utf8");
    kit = KIT_IDS.find((k) => index.includes(k)) ?? "";
  } catch { /* an app without a UI */ }
  return [kit, theme].filter(Boolean).join("/") || "app";
}

/** The long sample rows of ui-pages.json: what the classifier matches a violation's text against. */
export function longSamples(appDir: string): NonNullable<ClassifyContext["samples"]> {
  try {
    const d = JSON.parse(readFileSync(join(appDir, "ui-pages.json"), "utf8")) as { longSamples?: unknown };
    return Array.isArray(d.longSamples) ? (d.longSamples as NonNullable<ClassifyContext["samples"]>) : [];
  } catch {
    return [];
  }
}

export async function takeScreenshots(appDir: string, opts: ShotsOptions): Promise<ShotsResult> {
  if (!existsSync(join(appDir, "ui-pages.json"))) {
    throw new GateSetupError(`${appDir}/ui-pages.json is missing: the finish gate looks at a --ui app`);
  }
  const python = opts.python ?? process.env.STEPPER_PYTHON ?? (existsSync("/home/claude/.stepper-venv/bin/python") ? "/home/claude/.stepper-venv/bin/python" : "python3");
  const run = opts.run ?? spawnCapture;
  const start = opts.start ?? startApp;
  const script = opts.script ?? join(REPO_ROOT, "tools", "screenshots.py");
  const timeoutMs = opts.timeoutMs ?? 15 * 60_000;
  const cell = cellLabel(appDir);
  const ctx: ClassifyContext = { ...opts.ctx, samples: opts.ctx?.samples ?? longSamples(appDir) };
  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  if (opts.browser) env.BROWSER_EXECUTABLE_PATH = opts.browser;
  const probesDir = join(opts.outDir, "probes");
  rmSync(join(opts.outDir, "shots"), { recursive: true, force: true });
  mkdirSync(probesDir, { recursive: true });

  const violations: ProbeViolation[] = [];
  const failures: Failure[] = [];
  let shots = 0;
  let runs = 0;
  for (const profile of opts.profiles ?? PROFILES) {
    for (const viewport of opts.viewports ?? VIEWPORTS) {
      const label = `${profile} profile at ${viewport}`;
      const dir = join(opts.outDir, "shots", profile, viewport);
      const probesFile = join(probesDir, `${profile}.${viewport}.json`);
      let app: StartedApp | null = null;
      try {
        app = await start(appDir);
      } catch (e) {
        failures.push({ kind: "boot", owner: "generator", message: `the app did not start for the ${label}: ${(e as Error).message}` });
        continue;
      }
      try {
        runs++;
        const r = await run(python, [script, resolve(appDir), app.base, dir, "--profile", profile, "--viewport", viewport, "--probes", probesFile, "--cell", cell],
          { cwd: REPO_ROOT, env, timeoutMs });
        shots += Number(/^(\d+) screenshots$/m.exec(r.output)?.[1] ?? 0);
        // 0 clean, 3 violations with every page captured, 1 a page was not captured (the others are still judged).
        if (r.code === 2 || (r.code !== 0 && r.code !== 1 && r.code !== 3) || r.timedOut) {
          if (r.timedOut) failures.push({ kind: "boot", owner: "generator", message: `the screenshots of the ${label} did not finish within ${timeoutMs / 60_000} minutes` });
          else throw new GateSetupError(`tools/screenshots.py for the ${label} exited ${r.code}:\n${r.output.trimEnd().split("\n").slice(-10).join("\n")}`);
        }
        if (r.code === 1) {
          const why = r.output.split("\n").filter((l) => /^\s+\S|could not create|not captured/.test(l)).slice(0, 6).join(" | ");
          failures.push({ kind: "boot", owner: "generator", message: `some pages were not captured in the ${label}: ${why || "see the screenshot tool's output"}` });
        }
        if (existsSync(probesFile)) {
          const data = JSON.parse(readFileSync(probesFile, "utf8")) as { violations: ProbeViolation[] };
          for (const v of data.violations) violations.push({ ...v, png: v.png ? join(dir, v.png) : v.png });
        }
      } finally {
        await app.stop();
      }
    }
  }
  failures.push(...classifyProbes(violations, ctx));
  return { shots, violations, failures, runs };
}
