// The web layer depends on the model and the UI options, not on a backend (solid-refactor spec.md § Story 5): no
// non-test source under src/web/ imports from src/backend/. Ticket 07 settled A, so there is one exception:
// src/web/render.ts imports ../backend/typescript-web-host once, for the compatibility renderWeb.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const repo = join(__dirname, "..", "..");
const web = join(repo, "src", "web");
const backend = join(repo, "src", "backend");

/** Every .ts and .tsx source under dir, test files and declarations aside, sorted. */
function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sources(full));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) found.push(full);
  }
  return found.sort();
}

/** Every module a source imports, re-exports, requires or imports dynamically. */
function specifiers(text: string): string[] {
  const patterns = [/\bfrom\s*["']([^"']+)["']/g, /\bimport\s*["']([^"']+)["']/g, /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g, /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g];
  return patterns.flatMap((p) => [...text.matchAll(p)].map((m) => m[1]!));
}

/** "<file under src/web/>: <specifier>" for every import of a module under src/backend/. */
function backendImports(): string[] {
  const found: string[] = [];
  for (const file of sources(web)) {
    for (const s of specifiers(readFileSync(file, "utf8"))) {
      if (!s.startsWith(".")) continue;
      const rel = relative(backend, resolve(dirname(file), s));
      if (rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep))) found.push(`${relative(web, file).split(sep).join("/")}: ${s}`);
    }
  }
  return found;
}

test("src/web/ has sources to check, and the check sees an import of src/backend/", () => {
  const files = sources(web).map((f) => relative(web, f));
  for (const f of ["render.ts", "kits.ts", "render-pages.ts", "render-stepper.ts"]) assert.ok(files.includes(f), f);
  assert.ok(!files.some((f) => f.endsWith(".test.ts")), "test files are not checked");
  assert.deepEqual(specifiers(`import { a } from "../backend/x";\nexport { b } from './y';\nconst c = require("../backend/z");\nawait import("w");`), ["../backend/x", "./y", "../backend/z", "w"]);
});

test("no source under src/web/ imports from src/backend/, but render.ts's one import of ../backend/typescript-web-host", () => {
  const found = backendImports();
  const allowed = found.filter((x) => x === "render.ts: ../backend/typescript-web-host");
  assert.equal(allowed.length, 1, `render.ts imports ../backend/typescript-web-host once, for renderWeb; got ${JSON.stringify(found)}`);
  assert.deepEqual(found.filter((x) => x !== "render.ts: ../backend/typescript-web-host"), [], "src/web/ imports nothing else from src/backend/");
});
