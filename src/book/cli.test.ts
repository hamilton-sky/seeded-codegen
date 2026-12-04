import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "./cli";

async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await main(argv, (s) => (out += `${s}\n`), (s) => (err += `${s}\n`));
  return { code, out, err };
}
const withFile = async <T>(name: string, text: string, f: (p: string) => Promise<T>): Promise<T> => {
  const dir = mkdtempSync(join(tmpdir(), "book-cli-"));
  try {
    const p = join(dir, name);
    writeFileSync(p, text);
    return await f(p);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("book prints the root, a chapter and a not-found with suggestions", async () => {
  assert.match((await run(["book"])).out, /codegen: the book of this generator/);
  assert.match((await run(["book", "start-here"])).out, /five rules/i);
  const nf = await run(["book", "start-her"]);
  assert.equal(nf.code, 0);
  assert.match(nf.out, /start-here/);
});

test("topic ranks, and says so when nothing matches", async () => {
  assert.match((await run(["topic", "only", "a", "manager", "can", "approve"])).out, /^permissions\t/m);
  assert.match((await run(["topic", "zzzz"])).out, /nothing matches/);
  assert.equal((await run(["topic"])).code, 1);
});

test("check: exit 0 for a clean spec, 2 for errors, 6 for warnings under --strict, 1 for a bad call", async () => {
  const todos = readFileSync(join(__dirname, "..", "..", "examples", "http", "todos.spec.json"), "utf8");
  await withFile("clean.json", todos, async (p) => {
    const r = await run(["check", p, "--json"]);
    assert.equal(JSON.parse(r.out).errors.length, 0);
    assert.equal(r.code, 0);
  });
  // A prose field called `note` renders as a one-line input: a warning, never an error.
  const warned = JSON.parse(todos) as { resources: { fields: object[] }[] };
  warned.resources[0]!.fields.push({ name: "note", type: "string", optional: true });
  await withFile("warned.json", JSON.stringify(warned), async (p) => {
    assert.equal((await run(["check", p])).code, 0, "warnings never block");
    assert.equal((await run(["check", p, "--strict"])).code, 6);
  });
  await withFile("bad.json", "{ nope", async (p) => {
    const r = await run(["check", p]);
    assert.equal(r.code, 2);
    assert.match(r.out, /spec_not_json/);
  });
  await withFile("req.json", todos, async (p) => {
    assert.equal((await run(["check", p, "--request", "/no/such/file"])).code, 1);
  });
  assert.equal((await run(["check"])).code, 1);
  assert.equal((await run(["check", "a.json", "--bogus"])).code, 1);
  assert.equal((await run(["nothing"])).code, 1);
});
