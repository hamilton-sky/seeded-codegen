// Mode B (and C): the model builds the spec with the tools of builder-mcp.mjs, one claude CLI session, no other tools.
// toolset "builder" = typed tools (B, B-edit); toolset "patch" = apply_json_patch over the whole spec (C-edit).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HERE, MODELS, context, readRequest, validateSpec } from "./lib.mjs";
import { runClaude } from "../phase4/claude.mjs";

/** Per-session --max-budget-usd. */
export const BUILDER_CAP = { haiku: 1.5, opus: 4 };
export const MAX_TURNS = 150;
const SESSION_MINUTES = 25;

const TOOL_NOTES = {
  builder: `You build the spec with the tools of the \`builder\` server. They hold one spec in memory; every change you make is checked at once, and the reply lists the problems that change introduced in the whole spec. Do not answer with the spec as text, and do not write it any other way.

How to work: create the parents before the children that refer to them. Send several items per call (add_resource takes a resource with its fields and refs in one call; the other add_* tools take lists). Add a resource's state machine, computed fields, aggregates and permissions with their own tools after the resources they refer to exist. Use update_item and remove to correct a mistake. Call finish when you think the spec is complete: it runs the generator's full validation and refuses until it passes. When finish says you are done, stop and reply "done".`,
  patch: `You change the spec with the tools of the \`builder\` server. They hold the spec in memory; apply_json_patch applies an RFC 6902 JSON Patch to it (all or nothing) and the reply lists the problems the change introduced in the whole spec. Use get_spec first to read the spec and its array indexes. Do not answer with the spec as text, and do not write it any other way. Call finish when you think the change is complete: it runs the generator's full validation and refuses until it passes. When finish says you are done, stop and reply "done".`,
};

export function builderPrompt(request, { edit, toolset }) {
  const head = context();
  if (!edit) return `${head}\n\n---\n\n${TOOL_NOTES[toolset]}\n\nBuild the ApiSpec for this request:\n\n${readRequest(request)}`;
  return `${head}\n\n---\n\n${TOOL_NOTES[toolset]}\n\nThe builder already holds the current spec of a live app (read it with get_spec). Change it as this request says, and change nothing else:\n\n${readRequest(request)}`;
}

/** Same record shape as runOneshot. `initial` is a spec file path for the edit task. */
export async function runBuilder({ request, model, runDir, edit = false, initial = null, toolset = "builder", mode }) {
  mkdirSync(runDir, { recursive: true });
  const mcp = { mcpServers: { builder: { command: process.execPath, args: [join(HERE, "builder-mcp.mjs")],
    env: { BUILDER_RUN_DIR: runDir, BUILDER_TOOLSET: toolset, ...(initial ? { BUILDER_INITIAL: initial } : {}) } } } };
  writeFileSync(join(runDir, "mcp.json"), JSON.stringify(mcp, null, 2));
  const cap = BUILDER_CAP[model];
  const rec = { mode: mode ?? (edit ? "B-edit" : "B"), request, model, valid: false, retries: 0, rounds: 0, toolCalls: 0, toolErrors: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 }, costUsd: 0, seconds: 0, failure: "", spec: null, turns: 0, errorSamples: [] };
  const t0 = Date.now();
  const args = ["-p", builderPrompt(request, { edit, toolset }), "--model", MODELS[model], "--output-format", "json", "--max-budget-usd", String(cap),
    "--max-turns", String(MAX_TURNS), "--tools", "", "--mcp-config", join(runDir, "mcp.json"), "--strict-mcp-config", "--allowedTools", "mcp__builder"];
  const r = await runClaude({ args, cwd: runDir, env: process.env, timeoutMs: SESSION_MINUTES * 60_000, cap });
  writeFileSync(join(runDir, "call.json"), r.stdout);
  rec.costUsd = r.costUsd;
  rec.tokens = { input: r.tokens.input, output: r.tokens.output, cacheRead: r.tokens.cacheRead ?? 0, cacheCreation: r.tokens.cacheCreation ?? 0 };
  rec.turns = r.turns;
  rec.rounds = 1;
  rec.seconds = (Date.now() - t0) / 1000;

  // The server's own log: every tool call, whether it succeeded.
  const logFile = join(runDir, "tool-log.jsonl");
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  rec.toolCalls = log.length;
  rec.toolErrors = log.filter((l) => !l.ok).length;
  rec.retries = log.filter((l) => l.tool === "finish" && !l.ok).length; // finish refusals: the builder's version of a validator round
  rec.validateCalls = log.filter((l) => l.tool === "validate").length;
  rec.errorSamples = log.filter((l) => !l.ok).slice(0, 5).map((l) => `${l.tool}: ${l.error}`);

  const finalFile = join(runDir, "final.json");
  const currentFile = join(runDir, "spec.json");
  const finished = existsSync(finalFile);
  const file = finished ? finalFile : currentFile;
  if (existsSync(file)) rec.spec = JSON.parse(readFileSync(file, "utf8"));
  rec.valid = finished && validateSpec(rec.spec).length === 0;
  if (!rec.valid) {
    if (r.timedOut) rec.failure = "session timed out";
    else if (r.subtype === "error_max_budget_usd") rec.failure = `hit the budget cap ($${cap})`;
    else if (r.subtype === "error_max_turns") rec.failure = `hit the turn cap (${MAX_TURNS})`;
    else if (!r.json) rec.failure = `no CLI JSON (exit ${r.exitCode}): ${r.stderrTail.slice(0, 300)}`;
    else if (!finished) rec.failure = `stopped without a passing finish (subtype ${r.subtype}): ${String(r.result).slice(0, 200)}`;
    else rec.failure = "final spec does not validate";
  }
  return rec;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [request, model, out, edit] = process.argv.slice(2);
  const rec = await runBuilder({ request, model, runDir: out, edit: edit === "edit", initial: edit === "edit" ? join(HERE, "..", "..", "examples", "business", "helpdesk.spec.json") : null });
  const { spec, ...rest } = rec;
  console.log(JSON.stringify(rest, null, 1));
}
