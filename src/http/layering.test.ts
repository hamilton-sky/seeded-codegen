import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const srcHttp = join(__dirname, "..", "..", "src", "http");
const distHttp = __dirname;

/** The spec layer's own modules: spec.ts and the files ticket 05 split out of it. */
const SPEC_SIDE = ["spec.ts", "validate-fields.ts", "validate-hooks.ts", "validate-checks.ts", "ui-options.ts", "house-schema.ts"];

/** Every module specifier a TypeScript file imports or re-exports, static or dynamic. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:^|[;\s])(?:import|export)\s[^;]*?\sfrom\s*["']([^"']+)["']/g)) found.push(m[1]!);
  for (const m of text.matchAll(/(?:^|[;\s])import\s*["']([^"']+)["']/g)) found.push(m[1]!);
  for (const m of text.matchAll(/\b(?:require|import)\(\s*["']([^"']+)["']\s*\)/g)) found.push(m[1]!);
  return found;
}

test("the specifier reader sees every import form", () => {
  const text = `import { a } from "../web/a";\nimport type { B } from "../web/b";\nexport { c } from "../web/c";\nimport "../web/d";\nconst e = require("../web/e");\nimport {\n  f,\n} from "../web/f";`;
  assert.deepEqual(specifiers(text).sort(), ["../web/a", "../web/b", "../web/c", "../web/d", "../web/e", "../web/f"]);
});

test("spec.ts and the spec side's new modules import nothing from src/web/", () => {
  for (const file of SPEC_SIDE) {
    const path = join(srcHttp, file);
    assert.ok(existsSync(path), `${file} exists`);
    const web = specifiers(readFileSync(path, "utf8")).filter((s) => s === "../web" || s.startsWith("../web/"));
    assert.deepEqual(web, [], `${file} imports from src/web/`);
  }
});

test("each spec-side module loads on its own, with its exports defined", () => {
  const expected: Record<string, string[]> = {
    "spec.js": ["HOUSE_VALIDATORS", "RESOURCE_VALIDATORS", "HOUSE_SPEC_JSON_SCHEMA", "API_SPEC_JSON_SCHEMA", "HOOK_NAMES", "isDateString", "actionExportName"],
    "validate-fields.js": ["fieldOptionErrors", "isDateString"],
    "validate-hooks.js": ["hookAndActionValidator", "actionExportName", "ACTION_NAME"],
    "validate-checks.js": ["checkErrors"],
    "ui-options.js": ["KIT_IDS", "MOTION_LEVELS", "THEME_IDS", "DEFAULT_UI", "uiOptions", "uiOptionErrors"],
    "house-schema.js": ["houseSpecJsonSchema"],
  };
  for (const [file, names] of Object.entries(expected)) {
    // A fresh process per module, so each is the first one loaded: a cycle read too early shows as undefined or a throw.
    const script = `const m = require(${JSON.stringify(join(distHttp, file))}); const s = require(${JSON.stringify(join(distHttp, "spec.js"))});
      const missing = ${JSON.stringify(names)}.filter((n) => m[n] === undefined);
      const lists = [...s.HOUSE_VALIDATORS, ...s.RESOURCE_VALIDATORS].filter((v) => typeof v !== "function").length;
      process.stdout.write(JSON.stringify({ missing, lists, schema: typeof s.HOUSE_SPEC_JSON_SCHEMA }));`;
    const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env });
    assert.equal(r.status, 0, `${file} loads first: ${r.stderr}`);
    assert.deepEqual(JSON.parse(r.stdout), { missing: [], lists: 0, schema: "object" }, file);
  }
});

test("the modules spec.ts imports do not import spec.ts back at run time (the import graph stays acyclic)", () => {
  for (const file of SPEC_SIDE.filter((f) => f !== "spec.ts")) {
    const js = readFileSync(join(distHttp, file.replace(/\.ts$/, ".js")), "utf8");
    assert.deepEqual(specifiers(js).filter((s) => s === "./spec"), [], `${file} requires ./spec`);
  }
});
