import { build } from "../../agent-api";
import { usageLine } from "../../backend/pipeline";
import { TARGETS } from "../../backend/targets";
import { type Command, emit, parse } from "../io";

const usage = [usageLine(TARGETS).replace("[--force] [--allow-destructive] [--scaffold]", "[--force] [--allow-destructive] [--scaffold] [--json]")];

export const command: Command = {
  name: "build",
  summary: "validate a spec, generate the app, run its gate (exit 0 ok, 2 spec, 3 gate, 4 regeneration)",
  usage,
  async run(argv, io) {
    // build.js takes each of these at most once; so does this
    if (["--ui", "--backend", "--force"].some((f) => argv.filter((a) => a === f).length > 1)) {
      io.err(usageLine(TARGETS));
      return 1;
    }
    const p = parse(argv, { ui: { type: "string" }, backend: { type: "string" }, force: { type: "boolean" }, "allow-destructive": { type: "boolean" }, scaffold: { type: "boolean" } }, [usageLine(TARGETS)], io);
    if (typeof p === "number") return p;
    const [specPath, outDir] = p.positionals;
    // the usage line is the old build's, byte for byte
    if (p.positionals.length !== 2 || !specPath || !outDir) {
      io.err(usageLine(TARGETS));
      return 1;
    }
    const outcome = await build({ specPath, outDir, ui: p.values.ui as string | undefined, backend: p.values.backend as string | undefined, force: p.values.force === true, allowDestructive: p.values["allow-destructive"] === true, scaffold: p.values.scaffold === true });
    return emit(io, outcome, p.values.json === true);
  },
};
