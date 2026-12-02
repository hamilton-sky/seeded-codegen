// The wired targets one backend's CI leg runs, space separated, for the accept runners' target list:
// node trial/targets-for.mjs typescript|python
// A target runs on every backend unless its target.json names one ("backend"), and then only on that one: claims and
// hiring use auth, jobs and webhooks, which the Python backend refuses, and the Python-only targets' custom code is
// Python. A target is wired when targets/<t>/target.json exists.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKENDS = ["typescript", "python"];
const backend = process.argv[2];
if (process.argv.length !== 3 || !BACKENDS.includes(backend)) {
  console.error("usage: node trial/targets-for.mjs typescript|python");
  process.exit(1);
}
const targets = join(dirname(fileURLToPath(import.meta.url)), "..", "targets");
const names = readdirSync(targets).filter((n) => existsSync(join(targets, n, "target.json"))).sort().filter((n) => {
  let named;
  try {
    named = JSON.parse(readFileSync(join(targets, n, "target.json"), "utf8"))?.backend;
  } catch {
    return true; // an unreadable target.json is the runner's error line to print
  }
  return named === undefined || named === backend || !BACKENDS.includes(named);
});
console.log(names.join(" "));
