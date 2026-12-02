// The build as a pipeline of steps (spec.md § Story 4). build.ts runs them in this order, prints each failure's lines
// to the stream it names and exits with its code; nothing here prints or exits, so each step is unit-tested in
// process. The order decides which error a spec gets first, and is today's:
//   parseArgs -> checkUiName -> loadSpec -> validate -> render -> vendorTarball -> validateChecks -> plan -> apply -> gate
// Nothing here names a backend: the target the arguments chose (from the registry, targets.ts) renders, declares its
// custom files and runs its gate.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type ApiSpec, type Check, specShapeErrors, validateHouseSpec } from "../http/spec";
import { type ApiModel, buildApiModel } from "../model/api-model";
import { KITS, uiOptions } from "../web/kits";
import { uiNameErrors, uiSpecErrors } from "../web/render";
import { type Issue, validateWorkflows } from "../web/stepper-tools";
import { PFU_TARBALL_NAME, readPfuTarball, REPO_PFU_TARBALL } from "../web/vendor";
import { applyRegen, type Content, planRegen, type RegenPlan } from "./regen";
import { type BackendTarget, capabilityErrors, type Failure, type GateRunner, type Step } from "./target";
import { DEFAULT_TARGET, TARGETS } from "./targets";

export type { GateRunner, Step } from "./target";

export type BuildArgs = { specPath: string; outDir: string; ui?: string; target: BackendTarget; force: boolean };
/** How the stepper validates workflows: src/web/stepper-tools.ts validateWorkflows, or a stand-in in a test. */
export type ValidateWorkflows = typeof validateWorkflows;
export type Planned = { plan: RegenPlan; generated: Map<string, Content> };

const ok = <T>(value: T): Step<T> => ({ ok: true, value });
const failed = (exit: Failure["exit"], stdout: string[], stderr: string[] = []): Failure => ({ ok: false, exit, stdout, stderr });
/** Messages as the CLI prints them: one "- " line each, exit 2. */
const specFailure = (messages: readonly string[]): Failure => failed(2, messages.map((m) => `- ${m}`));
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The usage line, its --backend choices the registry's ids. */
export const usageLine = (targets: readonly BackendTarget[]): string =>
  `usage: build <spec.json> <outDir> [--ui <name>] [--backend ${targets.map((t) => t.id).join("|")}] [--force]`;

/**
 * <spec.json> <outDir>, then --ui <name>, --backend <a registered id> and --force at most once each, in any order;
 * anything else is exit 1 with the usage line on stderr. Without --backend the target is DEFAULT_TARGET.
 */
export function parseArgs(argv: string[], targets: readonly BackendTarget[] = TARGETS): Step<BuildArgs> {
  const usage = failed(1, [], [usageLine(targets)]);
  const [specPath, outArg, ...rest] = argv;
  if (!specPath || !outArg || specPath.startsWith("--") || outArg.startsWith("--")) return usage;
  let ui: string | undefined;
  let target: BackendTarget | undefined;
  let force = false;
  for (let i = 0; i < rest.length; i++) {
    const chosen = rest[i] === "--backend" && target === undefined ? targets.find((t) => t.id === rest[i + 1]) : undefined;
    if (rest[i] === "--force" && !force) force = true;
    else if (rest[i] === "--ui" && ui === undefined && i + 1 < rest.length) ui = rest[++i]!;
    else if (chosen !== undefined) {
      target = chosen;
      i++;
    } else return usage;
  }
  return ok({ specPath, outDir: resolve(outArg), ui, target: target ?? DEFAULT_TARGET, force });
}

/** The --ui name's problems, before the spec is read: exit 2. */
export function checkUiName(args: BuildArgs): Step<void> {
  if (args.ui === undefined) return ok(undefined);
  const errors = uiNameErrors(args.ui);
  return errors.length ? specFailure(errors) : ok(undefined);
}

/** The spec file's JSON; a file that cannot be read or parsed is exit 2. */
export function loadSpec(specPath: string): Step<unknown> {
  try {
    return ok(JSON.parse(readFileSync(specPath, "utf8")) as unknown);
  } catch (e) {
    return specFailure([`The spec is not valid JSON: ${message(e)}`]);
  }
}

/**
 * The spec's shape, then the house validators, then (with --ui) the UI's own checks of the model, then whether the
 * chosen target renders every feature the spec uses; each failure is exit 2. A spec the validators allow but the
 * model cannot be built from (e.g. two paths giving one table name) is exit 2 with the thrown message.
 */
export function validate(spec: unknown, args: BuildArgs, targets: readonly BackendTarget[] = TARGETS): Step<{ spec: ApiSpec; model: ApiModel }> {
  try {
    const errors = specShapeErrors(spec);
    if (!errors.length) errors.push(...validateHouseSpec(spec as ApiSpec));
    if (errors.length) return specFailure(errors);
    const model = buildApiModel(spec as ApiSpec);
    if (args.ui !== undefined) {
      const uiErrors = uiSpecErrors(model);
      if (uiErrors.length) return specFailure(uiErrors);
    }
    const refused = capabilityErrors(model, args.target, { ui: args.ui !== undefined }, targets);
    if (refused.length) return specFailure(refused);
    return ok({ spec: spec as ApiSpec, model });
  } catch (e) {
    return specFailure([message(e)]);
  }
}

/**
 * The target's files (with --ui the UI's too) and the custom-file stubs; a thrown error is exit 2. The files are
 * rendered twice and must agree: output that differs throws (a generator bug, not a spec problem).
 */
export function render(spec: ApiSpec, model: ApiModel, args: BuildArgs): Step<{ files: Map<string, string>; stubs: Map<string, string> }> {
  const options = { ui: args.ui, checks: spec.checks, uiOptions: spec.ui };
  let files: Map<string, string>;
  let stubs: Map<string, string>;
  try {
    files = args.target.render(model, options);
    stubs = args.target.stubs(model);
  } catch (e) {
    return specFailure([message(e)]);
  }
  if (JSON.stringify([...files]) !== JSON.stringify([...args.target.render(model, options)])) throw new Error("rendering is not deterministic");
  return ok({ files, stubs });
}

/**
 * The vendored panel-frame-ui tarball (PFU_TARBALL, else the repo's), checked against its pinned sha256 before anything
 * is written: only with --ui and a kit that ships one. A spec's `ui` only says how the UI looks, so a build without
 * --ui ignores it. A tarball that cannot be used is exit 2.
 */
export function vendorTarball(spec: ApiSpec, args: BuildArgs): Step<Buffer | undefined> {
  if (args.ui === undefined || !KITS[uiOptions(spec.ui).kit].tarball) return ok(undefined);
  const read = readPfuTarball(process.env.PFU_TARBALL || REPO_PFU_TARBALL);
  return "error" in read ? specFailure([read.error]) : ok(read.bytes);
}

/** A stepper issue as one line: `<path> <code>: <message>[; fix: <fix>][; see book <see>]`. */
const issueLine = (e: Issue): string =>
  `${e.path ? `${e.path} ` : ""}${e.code}: ${e.message}${e.fix ? `; fix: ${e.fix}` : ""}${e.see ? `; see book ${e.see}` : ""}`;

/**
 * One issue per problem: a misspelled param comes back as its unknown_param and, when the param it meant is required,
 * as that param's missing_param too. The second follows from the first and is dropped.
 */
function oneLinePerProblem(errors: Issue[]): Issue[] {
  const meant = new Set<string>();
  for (const e of errors) {
    if (e.code !== "unknown_param" || !Array.isArray(e.did_you_mean)) continue;
    const prefix = e.path.slice(0, e.path.lastIndexOf(".") + 1);
    for (const p of e.did_you_mean) if (typeof p === "string") meant.add(`${prefix}${p}`);
  }
  return errors.filter((e) => !(e.code === "missing_param" && meant.has(e.path)));
}

/** The rendered stepper site, written to a mkdtemp folder (removed after), validated with every check's workflow. */
async function checkProblems(rendered: ReadonlyMap<string, string>, name: string, checks: Check[], validateWith: ValidateWorkflows): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "build-checks-"));
  try {
    for (const [path, text] of rendered) {
      if (!path.startsWith("stepper-site/")) continue;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const workflows = checks.map((c) => join(dir, "stepper-site", "stepper", "sites", name, "workflows", `${name}_check_${c.name}.json`));
    const { reports } = await validateWith({ siteDir: join(dir, "stepper-site"), workflows });
    return reports.flatMap((r, i) => oneLinePerProblem(r.errors).map((e) => `- checks[${i}] "${checks[i]!.name}": ${issueLine(e)}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A spec's checks are workflows in the app's stepper site, so they need --ui (exit 2 without); before anything is
 * written, the stepper validates them with the app's own site installed. A bad block or param is a spec problem (exit
 * 2, one "- checks[<i>] ..." line each); a stepper that cannot be run is a gate failure (exit 3).
 */
export async function validateChecks(
  files: ReadonlyMap<string, string>,
  spec: ApiSpec,
  args: BuildArgs,
  validateWith: ValidateWorkflows = validateWorkflows,
): Promise<Step<void>> {
  const checks: Check[] = spec.checks ?? [];
  if (!checks.length) return ok(undefined);
  if (args.ui === undefined) {
    return specFailure(["checks: the spec has checks, which are written into the app's stepper site as workflows; build with --ui <name>, or leave checks out."]);
  }
  let problems: string[];
  try {
    problems = await checkProblems(files, args.ui, checks, validateWith);
  } catch (e) {
    return failed(3, [], [`GATE FAILED (stepper validate): ${message(e)}`]);
  }
  return problems.length ? failed(2, problems) : ok(undefined);
}

/**
 * What a generation may write and delete (regen.ts planRegen), with the vendored tarball as one more generated file.
 * A plan that would lose a hand edit, or that cannot be made safely, is exit 4 with one "- " line per path.
 */
export function plan(
  files: ReadonlyMap<string, string>,
  tarball: Buffer | undefined,
  stubs: ReadonlyMap<string, string>,
  args: BuildArgs,
  targets: readonly BackendTarget[] = TARGETS,
): Step<Planned> {
  const generated = new Map<string, Content>(files);
  if (tarball !== undefined) generated.set(`vendor/${PFU_TARBALL_NAME}`, tarball);
  const planned = planRegen(args.outDir, generated, stubs, args.force, targets);
  if (planned.refused.length) return failed(4, planned.refusals.map((r) => `- ${r.message}`));
  return ok({ plan: planned, generated });
}

/**
 * Writes the plan (regen.ts applyRegen) and returns the lines that report it: one "wrote stub:" per stub written and
 * one "note:" per custom file nothing asks for any more. A write that stops halfway is exit 4 with its "- " line.
 */
export function apply(planned: Planned, stubs: ReadonlyMap<string, string>, args: BuildArgs, targets: readonly BackendTarget[] = TARGETS): Step<{ lines: string[] }> {
  try {
    applyRegen(args.outDir, planned.plan, planned.generated, stubs, targets);
  } catch (e) {
    return failed(4, [`- ${message(e)}`]);
  }
  return ok({
    lines: [
      ...planned.plan.stubs.map((path) => `wrote stub: ${path}`),
      ...planned.plan.notes.map((path) => `note: ${path} is left as it is: no resource declares hooks or actions for it any more, so nothing imports it`),
    ],
  });
}

/** The chosen target's gate in the app folder, through `run`: its ok line, or GATE FAILED (exit 3) at the first failing step. */
export function gate(model: ApiModel, notes: readonly string[], args: BuildArgs, run: GateRunner): Step<{ okLine: string }> {
  return args.target.gate({ outDir: args.outDir, ui: args.ui, model, notes, run });
}
