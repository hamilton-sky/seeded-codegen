// Locks what the generator produces for the five example specs (none declares hooks or actions): the sha256 of
// every file renderBackend and renderWeb return, and of the structured-output schema the seeded trial sends.
// The hashes in fixtures/render-golden.json were captured from the code before the escape-hatches feature.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "./http/generate";
import { API_SPEC_JSON_SCHEMA, type ApiSpec } from "./http/spec";
import { renderBackend } from "./backend/render";
import { renderWeb } from "./web/render";

const root = join(__dirname, "..");
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

type Golden = { schema: string; specs: Record<string, { backend: Record<string, string>; web: Record<string, string> }> };
const golden = JSON.parse(readFileSync(join(root, "src", "fixtures", "render-golden.json"), "utf8")) as Golden;

test("API_SPEC_JSON_SCHEMA is unchanged", () => {
  assert.equal(golden.schema, "36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6");
  assert.equal(sha256(JSON.stringify(API_SPEC_JSON_SCHEMA)), golden.schema, "sha256(JSON.stringify(API_SPEC_JSON_SCHEMA)) moved");
});

test("the golden file covers the five example specs", () => {
  assert.deepEqual(Object.keys(golden.specs).sort(), ["blog", "books", "contacts", "inventory", "todos"]);
});

/** Every path whose hash moved, appeared or disappeared, as "<path>: <why>". */
function moved(files: Map<string, string>, expected: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const [path, text] of files) {
    if (!(path in expected)) problems.push(`${path}: new file`);
    else if (sha256(text) !== expected[path]) problems.push(`${path}: hash moved`);
  }
  for (const path of Object.keys(expected)) if (!files.has(path)) problems.push(`${path}: no longer rendered`);
  return problems;
}

for (const stem of Object.keys(golden.specs).sort()) {
  const spec = (): ApiSpec => JSON.parse(readFileSync(join(root, "examples", "http", `${stem}.spec.json`), "utf8")) as ApiSpec;
  const expected = golden.specs[stem]!;

  test(`${stem}: every file renderBackend returns has its golden hash`, () => {
    assert.deepEqual(moved(renderBackend(buildApiModel(spec())), expected.backend), [], `${stem} backend files moved`);
  });

  test(`${stem}: every file renderWeb returns has its golden hash`, () => {
    assert.deepEqual(moved(renderWeb(buildApiModel(spec()), stem), expected.web), [], `${stem} web files moved`);
  });
}
