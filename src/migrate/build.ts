// TEMPORARY driver: `build` with the migration step the gate does not have yet. It runs the pipeline's own steps in
// their order and puts the migration planner in front of `apply` and the migration writer between `apply` and `gate`:
//
//   parseArgs -> loadSpec -> validate -> PLAN (exit 7 before anything is written) -> render -> plan -> apply
//     -> WRITE MIGRATIONS (renames, drizzle-kit generate, SQL scan, backfills) -> gate -> record applied spec + history
//
// Once src/backend/typescript-target.ts runs the planner and the writer in its gate (listed in docs/migrations.md), this
// file goes away and `build` does the same. Until then this is how the acceptance script exercises the real thing.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { apply, checkUiName, gate, type GateRunner, loadSpec, parseArgs, plan, render, type Step, validate, validateChecks, vendorTarball } from "../backend/pipeline";
import { APPLIED_SPEC, readAppliedSpec, writeAppliedSpec, writeHistory, writeMigrations, DRIZZLE_DIR } from "./drizzle";
import { formatPlan, planMigration } from "./plan";
import { EXIT_MIGRATION_REFUSED } from "./types";

const spawnRunner: GateRunner = (_step, command, args, { cwd, env }) => {
  const r = spawnSync(command, [...args], { cwd, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, signal: r.signal, error: r.error, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

function need<T>(step: Step<T>): T {
  if (step.ok) return step.value;
  for (const line of step.stdout) console.log(line);
  for (const line of step.stderr) console.error(line);
  process.exit(step.exit);
}

export async function migrateBuild(argv: string[]): Promise<void> {
  const allowDestructive = argv.includes("--allow-destructive");
  const args = need(parseArgs(argv.filter((a) => a !== "--allow-destructive")));
  need(checkUiName(args));
  const raw = need(loadSpec(args.specPath));
  const { spec, model } = need(validate(raw, args));

  const existing = existsSync(join(args.outDir, ".codegen-manifest.json"));
  const previous = existing ? readAppliedSpec(args.outDir) : null;
  let migration = null as ReturnType<typeof planMigration> | null;
  if (existing && previous === null && existsSync(join(args.outDir, DRIZZLE_DIR))) {
    console.log(`- ${APPLIED_SPEC} is missing in an app that already has migrations, so the change cannot be planned. Run "migrate baseline <appDir> --spec <the spec that built it>" first.`);
    process.exit(EXIT_MIGRATION_REFUSED);
  }
  if (previous !== null) {
    migration = planMigration(previous, raw, { allowDestructive });
    for (const line of formatPlan(migration)) console.log(line);
    if (migration.exitCode !== 0) process.exit(migration.exitCode);
  }

  const { files, stubs } = need(render(spec, model, args));
  const tarball = need(vendorTarball(spec, args));
  need(await validateChecks(files, spec, args));
  const planned = need(plan(files, tarball, stubs, args));
  for (const line of need(apply(planned, stubs, args)).lines) console.log(line);

  if (migration !== null && !migration.empty) {
    const written = writeMigrations(args.outDir, migration);
    if (!written.ok) {
      for (const line of written.lines) console.log(line);
      process.exit(written.exit);
    }
    for (const line of written.lines) console.log(line);
  }
  console.log(need(gate(model, planned.plan.notes, args, spawnRunner)).okLine);
  writeAppliedSpec(args.outDir, raw);
  writeHistory(args.outDir);
}
