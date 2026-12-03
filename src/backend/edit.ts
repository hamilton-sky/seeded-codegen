// CLI: node dist/backend/edit.js <spec.json> <patch.json> [--dry-run]
// Edit mode. Applies a patch (src/http/patch.ts: RFC 6902 operations whose array segments may be names) to the spec,
// then validates the result as build does. A refused operation or an invalid result prints one "- " line per problem and
// exits 2, and the spec file is not touched. Otherwise it prints one line per change ("+ /resources/SlaPolicy",
// "~ /resources/Ticket/fields/priority/default") and writes the new spec over the old one; --dry-run only prints. The
// app is regenerated from the edited spec by build, which keeps every custom file and writes stubs only for new ones.
// patch.json is either the operations array or `{ "ops": [...] }`, the shape the model's structured output has.
// exit: 0 applied (or would apply), 1 usage or an unreadable file, 2 refused or invalid.
import { readFileSync, writeFileSync } from "node:fs";
import { buildApiModel } from "../model/api-model";
import { applySpecPatch, specDiff } from "../http/patch";
import { type ApiSpec, specShapeErrors, validateHouseSpec } from "../http/spec";

/** Everything build checks before it renders, as messages; [] when the spec is good to generate. */
export function editedSpecErrors(spec: unknown): string[] {
  const shape = specShapeErrors(spec);
  if (shape.length) return shape;
  const errors = validateHouseSpec(spec as ApiSpec);
  if (errors.length) return errors;
  try {
    buildApiModel(spec as ApiSpec);
  } catch (e) {
    return [(e as Error).message];
  }
  return [];
}

/** The patch applied and checked: the new spec and its change lines, or the problems. */
export function editSpec(spec: ApiSpec, patch: unknown): { spec: ApiSpec; changes: string[] } | { errors: string[] } {
  const ops = Array.isArray(patch) ? patch : typeof patch === "object" && patch !== null ? (patch as { ops?: unknown }).ops : undefined;
  const applied = applySpecPatch(spec, ops);
  if ("errors" in applied) return applied;
  const errors = editedSpecErrors(applied.spec);
  if (errors.length) return { errors: errors.map((e) => `after the patch: ${e}`) };
  return { spec: applied.spec, changes: specDiff(spec, applied.spec) };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const rest = argv.filter((a) => a !== "--dry-run");
  if (rest.length !== 2 || rest.some((a) => a.startsWith("--"))) {
    console.error("usage: edit <spec.json> <patch.json> [--dry-run]");
    process.exit(1);
  }
  const [specPath, patchPath] = rest as [string, string];
  const readJson = (p: string, what: string): unknown => {
    try {
      return JSON.parse(readFileSync(p, "utf8"));
    } catch (e) {
      console.error(`edit: cannot read the ${what} ${p}: ${(e as Error).message}`);
      process.exit(1);
    }
  };
  const spec = readJson(specPath, "spec") as ApiSpec;
  const patch = readJson(patchPath, "patch");
  const result = editSpec(spec, patch);
  if ("errors" in result) {
    console.log(result.errors.map((e) => `- ${e}`).join("\n"));
    process.exit(2);
  }
  console.log(result.changes.length ? result.changes.join("\n") : "no change");
  if (!dryRun) writeFileSync(specPath, JSON.stringify(result.spec, null, 2) + "\n");
}
