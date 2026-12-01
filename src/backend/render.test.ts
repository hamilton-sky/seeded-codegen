import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { kebab } from "./names";
import { renderBackend } from "./render";

const examples = join(__dirname, "..", "..", "examples", "http");
const runtimeDir = join(__dirname, "..", "..", "backend-runtime");

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], `${name} spec is valid`);
  return buildApiModel(spec);
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered`);
  return text;
}

const PINNED = {
  dependencies: { "@electric-sql/pglite": "0.6.1", "drizzle-orm": "0.45.4", express: "5.3.0", zod: "4.6.7" },
  devDependencies: { "@types/express": "5.0.6", "@types/node": "24.19.4", "drizzle-kit": "0.31.11", typescript: "5.9.3" },
};

for (const name of ["todos", "blog"]) {
  test(`${name}: the file set`, () => {
    const model = load(name);
    const files = renderBackend(model);
    for (const r of model.resources) {
      file(files, `src/shared/${kebab(r.name)}.ts`);
      file(files, `src/db/${kebab(r.name)}-schema.ts`);
    }
    for (const p of ["package.json", "tsconfig.json", "drizzle.config.ts", "src/db/schema.ts", "src/server/app.ts", "test/app.test.ts"]) file(files, p);
    for (const p of files.keys()) {
      assert.ok(!p.startsWith("drizzle/") && !p.startsWith("node_modules/") && !p.startsWith("/") && !p.includes(".."), `${p} is an app file`);
    }
  });

  test(`${name}: package.json has the pinned versions and the four scripts`, () => {
    const pkg = JSON.parse(file(renderBackend(load(name)), "package.json")) as Record<string, unknown>;
    assert.equal(pkg.name, "generated-backend");
    assert.equal(pkg.private, true);
    assert.equal(pkg.type, "module");
    assert.deepEqual(pkg.scripts, {
      start: "node src/server/main.ts",
      test: 'node --test "test/**/*.test.ts"',
      typecheck: "tsc -p tsconfig.json",
      "db:generate": "drizzle-kit generate",
    });
    assert.deepEqual(pkg.dependencies, PINNED.dependencies);
    assert.deepEqual(pkg.devDependencies, PINNED.devDependencies);
  });

  test(`${name}: tsconfig.json is strict with skipLibCheck`, () => {
    const ts = JSON.parse(file(renderBackend(load(name)), "tsconfig.json")) as { compilerOptions: Record<string, unknown>; include: string[] };
    assert.equal(ts.compilerOptions.strict, true);
    assert.equal(ts.compilerOptions.skipLibCheck, true);
    assert.equal(ts.compilerOptions.noUncheckedIndexedAccess, true);
    assert.equal(ts.compilerOptions.noEmit, true);
    assert.deepEqual(ts.include, ["src", "test", "drizzle.config.ts"]);
  });

  test(`${name}: every backend-runtime file is copied as is to src/db/ or src/server/`, () => {
    const files = renderBackend(load(name));
    const runtime = readdirSync(runtimeDir).filter((f) => f.endsWith(".ts"));
    for (const f of ["columns.ts", "client.ts", "http.ts", "main.ts"]) assert.ok(runtime.includes(f), `backend-runtime/${f} exists`);
    for (const f of runtime) {
      const copies = [`src/db/${f}`, `src/server/${f}`].filter((p) => files.has(p));
      assert.equal(copies.length, 1, `backend-runtime/${f} is copied exactly once`);
      assert.equal(files.get(copies[0]!), readFileSync(join(runtimeDir, f), "utf8"), `${copies[0]} equals backend-runtime/${f}`);
    }
    assert.ok(files.has("src/db/columns.ts") && files.has("src/db/client.ts"), "db runtime goes to src/db/");
    assert.ok(files.has("src/server/http.ts") && files.has("src/server/main.ts"), "server runtime goes to src/server/");
  });

  test(`${name}: rendering twice is identical`, () => {
    assert.deepEqual([...renderBackend(load(name))], [...renderBackend(load(name))]);
  });
}

test("app.ts mounts the runtime handlers; the generated test opens the database and checks GET /", () => {
  const files = renderBackend(load("blog"));
  const app = file(files, "src/server/app.ts");
  assert.match(app, /export function createApp\(/);
  assert.ok(app.includes(`from "./http.ts"`), app);
  const t = file(files, "test/app.test.ts");
  assert.ok(t.includes("openDb()"), t);
  assert.ok(t.includes("createApp(db)"), t);
  for (const table of ["authors", "posts"]) assert.ok(t.includes(table), `the test selects from ${table}`);
  const cfg = file(files, "drizzle.config.ts");
  assert.ok(cfg.includes(`"postgresql"`) && cfg.includes(`"./src/db/schema.ts"`) && cfg.includes(`"./drizzle"`), cfg);
});

test("backend-runtime/optional/hooks.ts is copied to src/server/hooks.ts only when a resource declares hooks or actions", () => {
  const hooksRuntime = readFileSync(join(runtimeDir, "optional", "hooks.ts"), "utf8");
  for (const name of ["todos", "books", "contacts", "inventory", "blog"]) assert.ok(!renderBackend(load(name)).has("src/server/hooks.ts"), name);
  const base = { name: "Item", path: "items", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "get", "delete"], filters: [], counters: [] };
  const variants: Record<string, unknown>[] = [{ hooks: ["beforeCreate"] }, { actions: [{ name: "archive" }] }, { hooks: [], actions: [] }];
  const copied = variants.map((extra) => renderBackend(buildApiModel({ resources: [{ ...base, ...extra }] } as unknown as ApiSpec)).get("src/server/hooks.ts"));
  assert.equal(copied[0], hooksRuntime, "hooks: copied as is");
  assert.equal(copied[1], hooksRuntime, "actions: copied as is");
  assert.equal(copied[2], undefined, "empty arrays declare nothing");
});

test("renderBackend never returns a custom file: stubs come from renderCustomStubs", () => {
  const spec = { resources: [{ name: "Item", path: "items", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "get"], filters: [], counters: [], actions: [{ name: "archive" }] }] } as unknown as ApiSpec;
  assert.ok(![...renderBackend(buildApiModel(spec)).keys()].some((p) => p.endsWith(".custom.ts")));
});
