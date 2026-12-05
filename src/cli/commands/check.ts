import { checkApp, checkLayout } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = ["usage: check <appDir> [--spec <spec.json>] [--json]", "  the layout check (exit 5 on problems); with --spec, also the custom-export check", "  to check a spec, use: lint <spec.json>"];

export const command: Command = {
  name: "check",
  summary: "check an app folder: generated files unedited, custom files exported as the spec calls them (exit 5)",
  usage,
  async run(argv, io) {
    const p = parse(argv, { spec: { type: "string" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 1) return usageFail(io, usage);
    const dir = p.positionals[0]!;
    const spec = p.values.spec as string | undefined;
    return emit(io, spec ? checkApp(dir, { specPath: spec }) : checkLayout(dir), p.values.json === true);
  },
};
