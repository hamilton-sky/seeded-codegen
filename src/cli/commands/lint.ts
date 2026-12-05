// `lint` is the book's spec checker; the printing and the exit codes (0 ok, 2 errors, 6 warnings under --strict) are
// src/book/cli.ts's, so the old `node dist/book/cli.js check` and this command cannot drift apart.
import { main as bookCli } from "../../book/cli";
import { type Command, parse, usageFail } from "../io";

const usage = ["usage: lint <spec.json> [--request <file>] [--backend <id>] [--stepper-dir <dir>] [--json] [--strict]"];

export const command: Command = {
  name: "lint",
  summary: "errors, warnings and notes for a spec, each with path, code, fix and chapter (exit 0, 2 errors, 6 warnings with --strict)",
  usage,
  async run(argv, io) {
    const p = parse(argv, { request: { type: "string" }, backend: { type: "string" }, "stepper-dir": { type: "string" }, strict: { type: "boolean" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 1) return usageFail(io, usage);
    const args = ["check", p.positionals[0]!];
    for (const k of ["request", "backend", "stepper-dir"] as const) if (typeof p.values[k] === "string") args.push(`--${k}`, p.values[k] as string);
    if (p.values.json === true) args.push("--json");
    if (p.values.strict === true) args.push("--strict");
    return bookCli(args, io.out, io.err);
  },
};
