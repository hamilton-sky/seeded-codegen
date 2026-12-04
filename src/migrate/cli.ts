// TEMPORARY entry: node dist/migrate/cli.js <command> ... until `codegen` (WP3.1) has `migrate` subcommands.
//   plan <appDir> --spec <new.json> [--json] [--allow-destructive]   the plan; exit 7 when it would be refused
//   baseline <appDir> [--spec <spec.json>] [--data-dir <dir>]        generate 0000 if there is none; record every migration as applied
//   history <appDir>                                                 exit 5 when a migration file was edited or deleted
//   build <spec.json> <appDir> [build options] [--allow-destructive] the pipeline with the migration step (build.ts)
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { migrateBuild } from "./build";
import { APPLIED_SPEC, generateBaseline, historyProblems, readAppliedSpec, readHistory, recordApplied, writeAppliedSpec, writeHistory } from "./drizzle";
import { formatPlan, planMigration } from "./plan";

const USAGE = [
  "usage: migrate plan <appDir> --spec <new.json> [--json] [--allow-destructive]",
  "       migrate baseline <appDir> [--spec <spec.json>] [--data-dir <dir>]",
  "       migrate history <appDir>",
  "       migrate build <spec.json> <appDir> [--ui <name>] [--backend <id>] [--force] [--allow-destructive]",
];

function usage(why?: string): never {
  if (why) console.error(why);
  console.error(USAGE.join("\n"));
  process.exit(1);
}

/** The value after `--name`, removed from `rest`; undefined when absent. */
function option(rest: string[], name: string): string | undefined {
  const i = rest.indexOf(name);
  if (i < 0) return undefined;
  const v = rest[i + 1];
  if (v === undefined || v.startsWith("--")) usage(`${name} needs a value`);
  rest.splice(i, 2);
  return v;
}
const flag = (rest: string[], name: string): boolean => {
  const i = rest.indexOf(name);
  if (i >= 0) rest.splice(i, 1);
  return i >= 0;
};

function appDirOf(arg: string | undefined): string {
  if (!arg || arg.startsWith("--")) usage();
  const dir = resolve(arg);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    console.log(`- ${dir} is not a folder.`);
    process.exit(1);
  }
  return dir;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    console.log(`- ${path} cannot be read as JSON: ${(e as Error).message}`);
    process.exit(2);
  }
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "build") return migrateBuild(rest);
  if (command === "plan") {
    const specPath = option(rest, "--spec");
    const json = flag(rest, "--json");
    const allowDestructive = flag(rest, "--allow-destructive");
    const dir = appDirOf(rest[0]);
    if (specPath === undefined || rest.length !== 1) usage();
    const previous = readAppliedSpec(dir);
    if (previous === null) {
      console.log(`- ${APPLIED_SPEC} is missing: there is nothing to plan against. Build the app once, or run "migrate baseline <appDir> --spec <the spec that built it>".`);
      process.exit(1);
    }
    const plan = planMigration(previous, readJson(resolve(specPath)), { allowDestructive });
    if (json) console.log(JSON.stringify(plan, null, 2));
    else for (const line of formatPlan(plan)) console.log(line);
    process.exit(plan.exitCode);
  }
  if (command === "baseline") {
    const specPath = option(rest, "--spec");
    const dataDir = option(rest, "--data-dir") ?? process.env.PGLITE_DATA_DIR;
    const dir = appDirOf(rest[0]);
    if (rest.length !== 1) usage();
    const made = generateBaseline(dir);
    if ("error" in made) {
      console.log(`- drizzle-kit could not write the baseline migration:\n${made.error}`);
      process.exit(3);
    }
    console.log(made.file ? `baseline migration ${made.file} written` : "drizzle/ already holds migrations: nothing generated");
    if (dataDir) {
      const rec = recordApplied(dir, dataDir);
      if ("error" in rec) {
        console.log(`- could not record the migrations in ${dataDir}: ${rec.error}`);
        process.exit(3);
      }
      console.log(`recorded ${rec.added} migration${rec.added === 1 ? "" : "s"} as applied in ${dataDir} (not run)`);
    } else console.log("no --data-dir (or PGLITE_DATA_DIR): nothing recorded in a database; the next start would run the baseline");
    if (specPath !== undefined) {
      if (readAppliedSpec(dir) !== null) {
        console.log(`- ${APPLIED_SPEC} exists already; baseline does not replace it.`);
        process.exit(1);
      }
      writeAppliedSpec(dir, readJson(resolve(specPath)));
      console.log(`${APPLIED_SPEC} written`);
    }
    writeHistory(dir);
    return;
  }
  if (command === "history") {
    const dir = appDirOf(rest[0]);
    const recorded = readHistory(dir);
    if (recorded === null) {
      console.log("ok: no migration history recorded yet");
      return;
    }
    const problems = historyProblems(dir, recorded);
    if (problems.length) {
      console.log(problems.join("\n"));
      process.exit(5);
    }
    console.log(`ok: migration history intact -> ${dir}`);
    return;
  }
  usage();
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
