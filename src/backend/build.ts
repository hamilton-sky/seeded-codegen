// CLI: node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--backend <id>] [--force] [--allow-destructive] [--scaffold]
// (the --backend ids are the registry's, src/backend/targets.ts; without --backend its DEFAULT_TARGET builds the app).
// Validates the spec (printing model-readable errors and exiting 2 if invalid), renders the app with the chosen
// backend target, writes it through the regeneration plan, then runs the target's gate in the app folder.
// With --ui it also checks the name and the vendored panel-frame-ui tarball, renders the UI with the backend, copies
// the tarball to <outDir>/vendor/, and the gate adds the web build.
// A spec using a feature the chosen backend does not render (its target's `supports`) is refused before rendering:
// one "- " line naming those features and a backend that renders them, exit 2, nothing written.
// A spec's `checks` need --ui: they are validated with the stepper (src/web/stepper-tools.ts) before anything is
// written, one "- checks[<i>] ..." line per problem and exit 2, or exit 3 when the stepper cannot be run.
// Before writing, regen.ts plans against the previous run's .codegen-manifest.json and .codegen-keep; a plan that
// would lose a hand edit, or that cannot be made safely, prints one "- " line per path and exits 4, writing nothing.
// If applying the plan stops halfway (a file changed after planning), it also exits 4, and the "- " line says how
// many files were already written or deleted and that running the same command again finishes the generation.
// Before rendering, a change to an app that was built before is planned against .codegen/applied-spec.json (src/migrate/):
// a destructive change, or a new required column with no default, prints one "- " line per refusal and exits 7 with nothing
// written, unless --allow-destructive says it is meant. What the plan allows is written as migrations before the gate, and a
// green gate records the spec and the migration history. A migration file edited or deleted since is exit 5.
// A gate step that fails prints GATE FAILED (<step>) with its output on stderr and exits 3; a passing gate prints the
// target's "ok:" line. Each stage is a step in pipeline.ts; this file only runs them in order, prints what they return
// and exits with their code.
import { spawnSync } from "node:child_process";
import { apply, checkUiName, gate, type GateRunner, loadSpec, parseArgs, plan, planChange, recordChange, render, type Step, validate, validateChecks, vendorTarball, writeChange } from "./pipeline";

/** The gate's runner: each step a child process in the app folder, its output captured. */
const spawnRunner: GateRunner = (_step, command, args, { cwd, env }) => {
  const r = spawnSync(command, [...args], { cwd, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, signal: r.signal, error: r.error, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

/** A step's value; a failed step's lines printed (stdout, then stderr) and its exit code. */
function need<T>(step: Step<T>): T {
  if (step.ok) return step.value;
  for (const line of step.stdout) console.log(line);
  for (const line of step.stderr) console.error(line);
  process.exit(step.exit);
}

async function main(): Promise<void> {
  const args = need(parseArgs(process.argv.slice(2)));
  need(checkUiName(args));
  const raw = need(loadSpec(args.specPath));
  const { spec, model } = need(validate(raw, args));
  // The change is planned against the spec the app was last built from before anything is rendered or written.
  const migration = need(planChange(raw, args));
  for (const line of migration.lines) console.log(line);
  const { files, stubs } = need(render(spec, model, args, migration.plan));
  const tarball = need(vendorTarball(spec, args));
  need(await validateChecks(files, spec, args));
  const planned = need(plan(files, tarball, stubs, args));
  for (const line of need(apply(planned, stubs, args)).lines) console.log(line);
  for (const line of need(writeChange(migration, args)).lines) console.log(line);
  const gated = need(gate(model, planned.plan.notes, args, spawnRunner));
  for (const w of gated.warnings ?? []) console.error(w);
  console.log(gated.okLine);
  recordChange(raw, args);
}

main().catch((e: unknown) => {
  // Not a step's failure but a generator bug (rendering is not deterministic, an unreadable folder): as before, the
  // error and its stack on stderr, exit 1.
  console.error(e);
  process.exit(1);
});
