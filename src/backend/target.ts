// A backend target: one language's renderers, its custom-file and tool-output rules, and its gate, behind one
// interface (spec.md § Interfaces). The registry is targets.ts; the build (pipeline.ts), the layout check (layout.ts)
// and regeneration (regen.ts) learn about a backend only from here, so a new backend is a folder with a target.ts and
// one line in targets.ts. This module holds the types, the capability check and the gate's step runner, and imports
// nothing that renders.
import type { Check } from "../http/spec";
import type { ApiModel } from "../model/api-model";
import { BUSINESS_FEATURES, type SpecFeature, specFeatures } from "../model/features";
import type { WebHost } from "../web/host";
import type { UiOptions } from "../http/ui-options";
import type { MigrationPlan } from "../migrate/types";

/** A pipeline step's result: its value, or the exit code and the exact lines the CLI prints for the failure. */
export type Step<T> = { ok: true; value: T } | { ok: false; exit: 1 | 2 | 3 | 4 | 5 | 7; stdout: string[]; stderr: string[] };
/** A failed Step, whatever the value would have been. */
export type Failure = Extract<Step<never>, { ok: false }>;

/** Runs one gate step: the shape of spawnSync's result (the CLI spawns; a test records). */
export type GateRunner = (
  step: string,
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
) => { status: number | null; signal: string | null; error?: Error; stdout: string; stderr: string };

/** What a target's gate is given: the app folder, the --ui name, the model, regen's notes and the runner. */
export type GateContext = {
  outDir: string;
  ui?: string;
  model: ApiModel;
  notes: readonly string[];
  run: GateRunner;
  /** Scaffold mode: the app is handed to the model as its own code, so the style and type steps (LENIENT_STEPS) only warn. Boot, install, migrations and the generated tests still stop the build. */
  lenient?: boolean;
};

/** The gate steps that only check how code is written, not what the app does: scaffold mode turns their failure into a warning. */
export const LENIENT_STEPS: ReadonlySet<string> = new Set(["tsc", "tsc (web)", "ruff", "mypy"]);

/**
 * `gateStep`, except that in a lenient gate a failing LENIENT_STEPS step is a warning (its first lines, appended to
 * `warnings`) and the gate goes on. Any other failure is the same GATE FAILED.
 */
export function gateStepOrWarn(lenient: boolean, warnings: string[], run: GateRunner, outDir: string, step: string, command: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): Failure | undefined {
  const failed = gateStep(run, outDir, step, command, args, env);
  if (!failed || !lenient || !LENIENT_STEPS.has(step)) return failed;
  const lines = failed.stderr.join("\n").split("\n").slice(1, 41);
  warnings.push(`warning (${step}): ${lines.length} lines of output, the first ones:\n${lines.join("\n")}`);
  return undefined;
}

/** What a target's render is given besides the model: the --ui name, the spec's checks and its `ui` options. */
export type RenderOptions = { ui?: string; checks?: Check[]; uiOptions?: Partial<UiOptions>; /** The planned change to an app built before: what a backend writes for the migration besides the app (Python's hints). */ migration?: MigrationPlan };

/**
 * Tool output the layout check skips: top-level folders, app-relative folders below the top, top-level files, folder
 * names at any depth, file suffixes at any depth.
 */
export type IgnoredOutput = {
  dirs: readonly string[];
  paths: readonly string[];
  files: readonly string[];
  anyDepthDirs: readonly string[];
  suffixes: readonly string[];
};

export interface BackendTarget {
  /** The --backend value. */
  id: string;
  /** The backend's name in a refusal: "The <label> backend does not render ...". */
  label: string;
  /** The spec features it renders; a spec using another is refused before rendering. "ui" exactly when webHost is set. */
  supports: ReadonlySet<SpecFeature>;
  render(model: ApiModel, options: RenderOptions): Map<string, string>;
  /** The custom files the spec asks for (path -> stub), written only where none exists yet. */
  stubs(model: ApiModel): Map<string, string>;
  /** The person's own code, at any depth: never written over, deleted or put in the manifest. */
  isCustomFile(path: string): boolean;
  /** The custom files' pattern, as the layout check's stray message names it. */
  customPattern: string;
  /** A stray file with one of these extensions is told to become a customPattern file. */
  sourceExtensions: readonly string[];
  /** The app folders regen scans, one level, for custom files no resource asks for any more. */
  customDirs: readonly string[];
  ignored: IgnoredOutput;
  gate(context: GateContext): Step<{ okLine: string; warnings?: string[] }>;
  /**
   * The migration files for a planned change (the planner is shared; how the SQL is written is the backend's), written
   * after the app's files and before the gate. Absent: the gate's own tooling writes them.
   */
  writeMigrations?(outDir: string, plan: MigrationPlan): { ok: true; lines: string[] } | { ok: false; exit: number; lines: string[] };
  /** Whether the app keeps its migrations as append-only history that `.codegen/migration-history.json` records (and the layout check verifies). */
  migrationHistory?: boolean;
  /** How the backend hosts a --ui app: the files it adds to renderUi's. Absent: no --ui on this backend. */
  webHost?: WebHost;
}

/** The words for a list: `a`, `a and b`, `a, b and c`. */
const and = (xs: readonly string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * Why `target` cannot render the model: one message naming every feature the spec uses that the target does not
 * support, the business rules it does render, and the first of `targets` that renders everything the spec uses; []
 * when it supports them all. The messages have no "- " in front.
 */
export function capabilityErrors(
  model: ApiModel,
  target: Pick<BackendTarget, "label" | "supports">,
  options: { ui: boolean },
  targets: readonly Pick<BackendTarget, "id" | "supports">[],
): string[] {
  const used = specFeatures(model, options);
  const missing = used.filter((f) => !target.supports.has(f));
  if (!missing.length) return [];
  const rules = BUSINESS_FEATURES.filter((f) => target.supports.has(f)).sort();
  const renders = rules.length ? and(rules) : "no business rules";
  const other = targets.find((t) => used.every((f) => t.supports.has(f)));
  const them = missing.length > 1 ? "those" : "that";
  const way = other ? `build this spec with --backend ${other.id}, or take ${them} out of the spec.` : `take ${them} out of the spec.`;
  return [`The ${target.label} backend does not render ${and(missing)} yet (it renders ${renders}): ${way}`];
}

/** The gate's failure for `step`: GATE FAILED and why, on stderr, exit 3. */
export const gateFailure = (step: string, message: string): Failure => ({ ok: false, exit: 3, stdout: [], stderr: [`GATE FAILED (${step}):\n${message}`] });

/**
 * Runs one gate step in the app folder through `run`; its failure (with the step's output) when it could not start,
 * was killed or did not exit 0, else undefined.
 */
export function gateStep(run: GateRunner, outDir: string, step: string, command: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): Failure | undefined {
  const r = run(step, command, args, { cwd: outDir, env });
  if (!r.error && r.status === 0) return undefined;
  const why = r.error ? `${r.error.message}\n` : r.status === null ? `killed by ${r.signal}\n` : "";
  return gateFailure(step, `${why}${r.stdout}${r.stderr}`);
}
