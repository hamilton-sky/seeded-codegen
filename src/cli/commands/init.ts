import { init } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = ["usage: init <dir> [--force] [--json]"];

export const command: Command = {
  name: "init",
  summary: "write spec.json (a minimal todo app), .codegen-keep and AGENTS.md",
  usage,
  async run(argv, io) {
    const p = parse(argv, { force: { type: "boolean" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 1) return usageFail(io, usage);
    return emit(io, init(p.positionals[0]!, { force: p.values.force === true }), p.values.json === true);
  },
};
