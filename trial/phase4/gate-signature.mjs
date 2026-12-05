// What a generator gate failure IS, for telling a repeat from progress (the seeded runner's retry loop): the step that
// failed and the sorted names of what failed in it, with no line numbers, test numbers, durations or paths. Two failures
// with one signature are the same failure: the model changed its files and the gate said the same thing again, so a third
// call will say it a third time. The loop stops there instead of spending the run's cost cap on a failure the model's
// files may not own (a generated test that asserts what no custom code can give).

/** The items a gate output names as failed, normalised: test titles, pytest ids, type and lint errors. */
export function failedItems(output) {
  const items = new Set();
  const lines = String(output).split("\n").map((l) => l.trimEnd());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    let m;
    if ((m = /^not ok \d+ - (.+)$/.exec(line))) items.add(m[1]);
    else if ((m = /^FAILED (\S+)/.exec(line))) items.add(m[1].replace(/\[.*$/, ""));
    // mypy: path:12: error: message  [code]    tsc: path(12,3): error TS2304: message
    else if ((m = /^([^\s:()]+)(?::\d+(?::\d+)?|\(\d+,\d+\)): error:? (.+)$/.exec(line))) items.add(`${m[1]}: ${m[2]}`);
    // ruff: CODE message, with its location on the next line
    else if ((m = /^([A-Z]{1,5}\d{2,4}) (?:\[\*\] )?(.+)$/.exec(line)) && /^-->\s/.test((lines[i + 1] ?? "").trim())) items.add(`${m[1]} ${m[2]}`);
  }
  return [...items].sort();
}

/** The step of `GATE FAILED (step)`, else "". */
export function failedStep(output) {
  const m = /GATE FAILED \(([^)]*)\)/.exec(String(output));
  return m ? m[1] : "";
}

/** A string equal for two failures that say the same thing. */
export function gateSignature(output) {
  const text = String(output);
  const step = failedStep(text);
  const items = failedItems(text);
  if (items.length) return `${step}\n${items.join("\n")}`;
  // Nothing recognisable named: the first lines of the failure with their numbers blanked.
  const at = text.indexOf("GATE FAILED");
  const body = (at >= 0 ? text.slice(at) : text).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6);
  return `${step}\n${body.map((l) => l.replace(/\d+(\.\d+)?/g, "#")).join("\n")}`;
}

/** A line for a run's reason: what failed, at most `n` items. */
export function failureSummary(output, n = 12) {
  const step = failedStep(output);
  const items = failedItems(output);
  if (!items.length) return "";
  return `${step ? `${step}: ` : ""}${items.length} failed: ${items.slice(0, n).join("; ")}${items.length > n ? `; and ${items.length - n} more` : ""}`;
}
