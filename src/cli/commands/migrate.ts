import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { migrateApply, migrateBaseline, migratePlan, type Outcome } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = [
  "usage: migrate plan <appDir> --spec <new.json> [--allow-destructive] [--json]",
  "       migrate apply <appDir> --spec <new.json> [--ui <name>] [--backend <id>] [--force] [--allow-destructive]",
  "       migrate baseline <appDir> [--spec <spec.json>] [--data-dir <dir>]",
  "  exit 7: the plan would drop or lose data and --allow-destructive was not given",
];

export const command: Command = {
  name: "migrate",
  summary: "plan, apply or baseline a database migration for a spec change (exit 7 when refused)",
  usage,
  async run(argv, io) {
    const [sub, ...rest] = argv;
    if (sub !== "plan" && sub !== "apply" && sub !== "baseline") return usageFail(io, usage);
    const p = parse(rest, { spec: { type: "string" }, "allow-destructive": { type: "boolean" }, ui: { type: "string" }, backend: { type: "string" }, force: { type: "boolean" }, "data-dir": { type: "string" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 1) return usageFail(io, usage);
    const dir = p.positionals[0]!;
    const spec = p.values.spec as string | undefined;
    const json = p.values.json === true;
    const allowDestructive = p.values["allow-destructive"] === true;
    let outcome: Outcome;
    if (sub === "baseline") outcome = migrateBaseline(dir, { spec, dataDir: p.values["data-dir"] as string | undefined });
    else {
      if (spec === undefined) return usageFail(io, usage);
      if (sub === "apply") outcome = await migrateApply(resolve(spec), dir, { ui: p.values.ui as string | undefined, backend: p.values.backend as string | undefined, force: p.values.force === true, allowDestructive });
      else {
        let next: unknown;
        try {
          next = JSON.parse(readFileSync(resolve(spec), "utf8"));
        } catch (e) {
          return emit(io, { ok: false, exit: 2, stdout: [`- ${spec} cannot be read as JSON: ${(e as Error).message}`], stderr: [] }, json);
        }
        outcome = migratePlan(dir, next, { allowDestructive });
      }
    }
    return emit(io, outcome, json);
  },
};
