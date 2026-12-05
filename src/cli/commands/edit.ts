import { edit } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = ["usage: edit <spec.json> <patch.json> [--dry-run]"];

export const command: Command = {
  name: "edit",
  summary: "apply an RFC 6902 patch to the spec and re-validate (exit 0 applied, 2 refused)",
  usage,
  async run(argv, io) {
    const p = parse(argv, { "dry-run": { type: "boolean" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 2) return usageFail(io, usage);
    return emit(io, edit(p.positionals[0]!, p.positionals[1]!, { dryRun: p.values["dry-run"] === true }), p.values.json === true);
  },
};
