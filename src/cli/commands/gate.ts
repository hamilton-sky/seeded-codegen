import { finishGate } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = ["usage: gate <appDir> [--spec <spec.json>] [--json]  (exit 6 when the finish gate fails)"];

export const command: Command = {
  name: "gate",
  summary: "the finish gate: everything an app must pass before it is called done (exit 6)",
  usage,
  async run(argv, io) {
    const p = parse(argv, { spec: { type: "string" } }, usage, io);
    if (typeof p === "number") return p;
    if (p.positionals.length !== 1) return usageFail(io, usage);
    return emit(io, await finishGate(p.positionals[0]!, { spec: p.values.spec as string | undefined }), p.values.json === true);
  },
};
