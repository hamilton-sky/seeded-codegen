// Mode A: the model fills the whole ApiSpec as structured output (--json-schema, no tools); the build's validators run
// on it here, and their messages go back through --resume, up to 3 retries. For an edit task the current spec is in
// the prompt and the model returns the whole new spec.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODELS, context, readRequest, specSchema, validateSpec } from "./lib.mjs";
import { runClaude } from "../phase4/claude.mjs";

export const MAX_RETRIES = 3;
/** Per-call --max-budget-usd. */
export const ONESHOT_CAP = { haiku: 0.6, opus: 2 };
const CALL_MINUTES = 12;

export function oneshotPrompt(request, { edit = false, current = null } = {}) {
  const base = context();
  if (!edit) return `${base}\n\n---\n\nFill in the ApiSpec for this request:\n\n${readRequest(request)}\n\nAnswer with the ApiSpec as your structured output.`;
  return `${base}\n\n---\n\nThis is the current spec of a live app:\n\`\`\`json\n${JSON.stringify(current, null, 2)}\n\`\`\`\n\nChange it as this request says, and change nothing else:\n\n${readRequest(request)}\n\nAnswer with the whole updated ApiSpec as your structured output.`;
}

export const retryPrompt = (problems) => `The generator rejected that spec:\n${problems.map((e) => `- ${e}`).join("\n")}\n\nReturn the corrected ApiSpec, whole, as your structured output.`;

/** Returns a record of the run (see run-all.mjs); the final spec is in <runDir>/spec.json when there is one. */
export async function runOneshot({ request, model, runDir, edit = false, current = null }) {
  mkdirSync(runDir, { recursive: true });
  const schema = JSON.stringify(specSchema());
  const cap = ONESHOT_CAP[model];
  const rec = { mode: edit ? "A-edit" : "A", request, model, valid: false, retries: 0, rounds: 0, toolCalls: null, toolErrors: null,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 }, costUsd: 0, seconds: 0, failure: "", spec: null, validatorMessages: [] };
  const t0 = Date.now();
  let prompt = oneshotPrompt(request, { edit, current });
  let session = null;
  for (;;) {
    const args = ["-p", prompt, "--model", MODELS[model], "--output-format", "json", "--max-budget-usd", String(cap), "--tools", "", "--strict-mcp-config", "--json-schema", schema];
    if (session) args.push("--resume", session);
    rec.rounds++;
    const r = await runClaude({ args, cwd: runDir, env: process.env, timeoutMs: CALL_MINUTES * 60_000, cap });
    writeFileSync(join(runDir, `call.${rec.rounds}.json`), r.stdout);
    rec.costUsd += r.costUsd;
    rec.tokens.input += r.tokens.input; rec.tokens.output += r.tokens.output;
    rec.tokens.cacheRead += r.tokens.cacheRead ?? 0; rec.tokens.cacheCreation += r.tokens.cacheCreation ?? 0;
    if (r.sessionId) session = r.sessionId;
    if (r.timedOut) { rec.failure = `call ${rec.rounds} timed out`; break; }
    if (r.subtype === "error_max_budget_usd") { rec.failure = `call ${rec.rounds} hit its budget cap ($${cap})`; break; }
    if (!r.json || r.isError || r.exitCode !== 0 || r.structuredOutput === null || typeof r.structuredOutput !== "object") {
      rec.failure = `call ${rec.rounds}: no structured output (subtype ${r.subtype}, ${String(r.result ?? r.stderrTail).slice(0, 300)})`;
      break;
    }
    const spec = r.structuredOutput;
    writeFileSync(join(runDir, `spec.${rec.rounds - 1}.json`), JSON.stringify(spec, null, 2));
    rec.spec = spec;
    const errors = validateSpec(spec);
    if (!errors.length) { rec.valid = true; break; }
    rec.validatorMessages.push(errors);
    if (rec.retries >= MAX_RETRIES) { rec.failure = `still invalid after ${MAX_RETRIES} retries: ${errors.slice(0, 3).join(" | ")}`; break; }
    if (!session) { rec.failure = "no session to resume"; break; }
    rec.retries++;
    prompt = retryPrompt(errors);
  }
  rec.seconds = (Date.now() - t0) / 1000;
  if (rec.spec) writeFileSync(join(runDir, "spec.json"), JSON.stringify(rec.spec, null, 2));
  return rec;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [request, model, out] = process.argv.slice(2);
  const rec = await runOneshot({ request, model, runDir: out });
  const { spec, ...rest } = rec;
  console.log(JSON.stringify(rest, null, 1));
}
