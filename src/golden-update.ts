// Rewrites src/render-golden.test.json from what the generator renders now: `npm run golden:update`.
// Review the diff (git diff src/render-golden.test.json) before committing: a moved hash means app output changed.
// The schema hash is never rewritten: API_SPEC_JSON_SCHEMA (v2) is frozen.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "./http/generate";
import type { ApiSpec } from "./http/spec";
import { renderBackend } from "./backend/render";
import { renderWeb } from "./web/render";

const root = join(__dirname, "..");
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const path = join(root, "src", "render-golden.test.json");
type Golden = { schema: string; specs: Record<string, { backend: Record<string, string>; web: Record<string, string> }> };
const golden = JSON.parse(readFileSync(path, "utf8")) as Golden;
const hashes = (files: Map<string, string>): Record<string, string> =>
  Object.fromEntries([...files].map(([p, text]) => [p, sha256(text)]));
for (const stem of Object.keys(golden.specs)) {
  // A fresh model per renderer, as the test does: a renderer may annotate the model it is given.
  const model = (): ReturnType<typeof buildApiModel> =>
    buildApiModel(JSON.parse(readFileSync(join(root, "examples", "http", `${stem}.spec.json`), "utf8")) as ApiSpec);
  golden.specs[stem] = { backend: hashes(renderBackend(model())), web: hashes(renderWeb(model(), stem)) };
}
writeFileSync(path, JSON.stringify(golden, null, 2) + "\n");
console.log(`rewrote ${path}`);
