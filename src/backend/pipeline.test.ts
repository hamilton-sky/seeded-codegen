// Loaded first, on its own: the pipeline must load without the rest of the generator having been loaded before it.
// Every step runs in this process; nothing here starts another one (a recording GateRunner stands in for the gate).
import { apply, checkUiName, type GateRunner, gate, loadSpec, parseArgs, plan, render, validate, validateChecks, vendorTarball } from "./pipeline";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { SpecFeature } from "../model/features";
import { buildApiModel } from "../model/api-model";
import { type ApiSpec, specShapeErrors, validateHouseSpec } from "../http/spec";
import { renderWeb, uiNameErrors } from "../web/render";
import { PFU_TARBALL_NAME, readPfuTarball, REPO_PFU_TARBALL } from "../web/vendor";
import { renderPythonBackend } from "./python/render";
import { renderPythonCustomStubs } from "./python/render-custom";
import { renderBackend } from "./render";
import { renderCustomStubs } from "./render-custom";
import type { BackendTarget } from "./target";
import { PYTHON_TARGET, TARGETS, TYPESCRIPT_TARGET } from "./targets";

const repo = join(__dirname, "..", "..");
const USAGE = "usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force] [--allow-destructive] [--scaffold]";
const HOOKS = join(repo, "src", "fixtures", "hooks.spec.json");
const CHECKS = join(repo, "src", "fixtures", "checks.spec.json");
const HELPDESK = join(repo, "examples", "business", "helpdesk.spec.json");
/** What a backend that renders only state machines, computed fields, aggregates, readOnly and whileParent says of the helpdesk. */
const HELPDESK_REFUSAL_LINE =
  "- The COBOL backend does not render auth, jobs, owner, permissions and webhooks yet (it renders aggregates, computed, readOnly, stateMachine and whileParent): build this spec with --backend typescript, or take those out of the spec.";
const NOTE = (path: string) => `note: ${path} is left as it is: no resource declares hooks or actions for it any more, so nothing imports it`;

const root = mkdtempSync(join(tmpdir(), "pipeline-test-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
/** A fresh folder, removed when the process exits. */
const scratch = (): string => mkdtempSync(join(root, "case-"));
const put = (dir: string, files: Record<string, string>): void => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const readSpec = (path: string): ApiSpec => JSON.parse(readFileSync(path, "utf8")) as ApiSpec;
const fail = (exit: number, stdout: string[], stderr: string[] = []) => ({ ok: false, exit, stdout, stderr });

/** parseArgs, checkUiName, loadSpec, validate and render for a spec file, each asserted to pass. */
function through(specPath: string, extra: string[] = [], outDir = join(scratch(), "app")) {
  const a = parseArgs([specPath, outDir, ...extra]);
  assert.ok(a.ok, JSON.stringify(a));
  assert.ok(checkUiName(a.value).ok);
  const l = loadSpec(specPath);
  assert.ok(l.ok, JSON.stringify(l));
  const v = validate(l.value, a.value);
  assert.ok(v.ok, JSON.stringify(v));
  const r = render(v.value.spec, v.value.model, a.value);
  assert.ok(r.ok, JSON.stringify(r));
  return { args: a.value, spec: v.value.spec, model: v.value.model, files: r.value.files, stubs: r.value.stubs };
}

/** A GateRunner that records each call and answers with `answer` (default: exit 0, no output). */
function recorder(answer: (step: string, command: string, args: readonly string[]) => Partial<ReturnType<GateRunner>> = () => ({})) {
  const calls: { step: string; command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  const runner: GateRunner = (step, command, args, options) => {
    calls.push({ step, command, args: [...args], cwd: options.cwd, env: options.env });
    return { status: 0, signal: null, stdout: "", stderr: "", ...answer(step, command, args) };
  };
  return { runner, calls };
}

/** Runs fn with process.env[name] set to value (deleted when undefined), then puts it back. */
function withEnv<T>(name: string, value: string | undefined, fn: () => T): T {
  const saved = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  try {
    return fn();
  } finally {
    if (saved === undefined) delete process.env[name];
    else process.env[name] = saved;
  }
}

// ── parseArgs ─────────────────────────────────────────────────────────────────────────────────────────

test("parseArgs: <spec> <out>, then --ui, --backend and --force at most once each, in any order", () => {
  const a = parseArgs(["spec.json", "out/app"]);
  assert.deepEqual(a, { ok: true, value: { specPath: "spec.json", outDir: resolve("out/app"), ui: undefined, target: TYPESCRIPT_TARGET, force: false, allowDestructive: false, scaffold: false } });
  const b = parseArgs(["spec.json", "/tmp/x", "--force", "--backend", "python", "--ui", "shop"]);
  assert.deepEqual(b, { ok: true, value: { specPath: "spec.json", outDir: "/tmp/x", ui: "shop", target: PYTHON_TARGET, force: true, allowDestructive: false, scaffold: false } });
  const e = parseArgs(["spec.json", "/tmp/x", "--allow-destructive"]);
  assert.ok(e.ok && e.value.allowDestructive && !e.value.force);
  assert.equal(parseArgs(["spec.json", "/tmp/x", "--allow-destructive", "--allow-destructive"]).ok, false);
  const c = parseArgs(["spec.json", "out", "--backend", "typescript"], TARGETS);
  assert.ok(c.ok && c.value.target === TYPESCRIPT_TARGET);
  // As today, --ui takes the next argument whatever it is; checkUiName then refuses a bad name.
  const d = parseArgs(["spec.json", "out", "--ui", "--force"]);
  assert.ok(d.ok && d.value.ui === "--force" && !d.value.force);
});

test("parseArgs: anything else is exit 1 with today's usage line on stderr", () => {
  for (const argv of [
    [], ["spec.json"], ["--ui", "x"], ["spec.json", "--force"], ["--force", "out"], ["", "out"], ["spec.json", ""],
    ["spec.json", "out", "--force", "--force"], ["spec.json", "out", "--ui"], ["spec.json", "out", "--ui", "a", "--ui", "b"],
    ["spec.json", "out", "--backend"], ["spec.json", "out", "--backend", "ruby"], ["spec.json", "out", "--backend", "Python"],
    ["spec.json", "out", "--backend", "python", "--backend", "python"], ["spec.json", "out", "--verbose"], ["spec.json", "out", "extra"],
  ]) {
    assert.deepEqual(parseArgs(argv), fail(1, [], [USAGE]), JSON.stringify(argv));
  }
});

// ── checkUiName, loadSpec ─────────────────────────────────────────────────────────────────────────────

test("checkUiName: passes without --ui and with a good name; a bad name is exit 2 with uiNameErrors' lines", () => {
  const args = parseArgs(["spec.json", "out"]);
  assert.ok(args.ok);
  assert.deepEqual(checkUiName(args.value), { ok: true, value: undefined });
  assert.deepEqual(checkUiName({ ...args.value, ui: "shop" }), { ok: true, value: undefined });
  for (const name of ["Shop", "shared", "http", "1x", "", "--force"]) {
    const errors = uiNameErrors(name);
    assert.ok(errors.length, name);
    assert.deepEqual(checkUiName({ ...args.value, ui: name }), fail(2, errors.map((e) => `- ${e}`)), name);
  }
});

test("loadSpec: the parsed JSON, or exit 2 with today's not-JSON line (a missing file too)", () => {
  assert.deepEqual(loadSpec(HOOKS), { ok: true, value: readSpec(HOOKS) });
  const dir = scratch();
  const why = (path: string): string => {
    try {
      JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error(`${path} parsed`);
  };
  for (const [name, text] of [["broken.json", '{ "resources": ['], ["empty.json", ""]] as const) {
    writeFileSync(join(dir, name), text);
    assert.deepEqual(loadSpec(join(dir, name)), fail(2, [`- The spec is not valid JSON: ${why(join(dir, name))}`]), name);
  }
  const missing = join(dir, "missing.json");
  assert.deepEqual(loadSpec(missing), fail(2, [`- The spec is not valid JSON: ${why(missing)}`]));
  assert.ok(why(missing).includes("ENOENT"));
});

// ── validate ──────────────────────────────────────────────────────────────────────────────────────────

const OPS = ["create", "list", "get", "update", "delete"];
const plain = (extra: Record<string, unknown> = {}) => ({ resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], filters: [], counters: [], operations: OPS, ...extra }] });

test("validate: the shape, then the house validators, each exit 2 with their lines", () => {
  const args = parseArgs(["spec.json", "out"]);
  assert.ok(args.ok);
  for (const shape of [null, [], "x", { resources: "x" }, { resources: [{ name: 1 }] }]) {
    const errors = specShapeErrors(shape);
    assert.ok(errors.length, JSON.stringify(shape));
    assert.deepEqual(validate(shape, args.value), fail(2, errors.map((e) => `- ${e}`)), JSON.stringify(shape));
  }
  const house = { ...plain({ hooks: ["onSave"] }), ui: { theme: "nope" } } as unknown as ApiSpec;
  const errors = validateHouseSpec(house);
  assert.ok(errors.length >= 2, JSON.stringify(errors));
  assert.deepEqual(validate(house, args.value), fail(2, errors.map((e) => `- ${e}`)));
  const good = readSpec(HOOKS);
  assert.deepEqual(validate(good, args.value), { ok: true, value: { spec: good, model: buildApiModel(good) } });
});

test("validate: uiSpecErrors only with --ui, before the capability check", () => {
  const args = parseArgs(["spec.json", "out"]);
  assert.ok(args.ok);
  const atUi = { resources: [{ ...plain().resources[0]!, name: "Page", path: "ui" }] };
  assert.ok(validate(atUi, args.value).ok, 'path "ui" is fine without --ui');
  const uiLine = '- Page: path "ui" is where --ui serves the UI; choose another path.';
  assert.deepEqual(validate(atUi, { ...args.value, ui: "app" }), fail(2, [uiLine]));
  const authed = { ...atUi, auth: { roles: ["admin"] } };
  assert.deepEqual(validate(authed, { ...args.value, ui: "app", target: PYTHON_TARGET }), fail(2, [uiLine]));
});

test("validate: a spec the chosen target does not render is exit 2 with one line; Python renders the helpdesk", () => {
  const helpdesk = readSpec(HELPDESK);
  const ts = parseArgs([HELPDESK, "out"]);
  const py = parseArgs([HELPDESK, "out", "--backend", "python"]);
  assert.ok(ts.ok && py.ok);
  assert.ok(validate(helpdesk, ts.value).ok, "TypeScript renders helpdesk");
  assert.ok(validate(helpdesk, py.value).ok, "and so does Python");
  assert.ok(validate(helpdesk, { ...py.value, ui: "desk" }).ok);
  const cobol: BackendTarget = { ...PYTHON_TARGET, id: "cobol", label: "COBOL", supports: new Set<SpecFeature>(["aggregates", "computed", "readOnly", "stateMachine", "ui", "whileParent"]) };
  assert.deepEqual(validate(helpdesk, { ...py.value, target: cobol }, [cobol, TYPESCRIPT_TARGET]), fail(2, [HELPDESK_REFUSAL_LINE]));
  assert.deepEqual(validate(helpdesk, { ...py.value, target: cobol, ui: "desk" }, [cobol, TYPESCRIPT_TARGET]), fail(2, [HELPDESK_REFUSAL_LINE]));
  // A house error comes first.
  const broken = { ...helpdesk, ui: { kit: "bootstrap" } } as unknown as ApiSpec;
  assert.deepEqual(validate(broken, py.value), fail(2, validateHouseSpec(broken).map((e) => `- ${e}`)));
  // The registry it is given decides the way out.
  assert.deepEqual(validate(helpdesk, { ...py.value, target: cobol }, [cobol, PYTHON_TARGET, TYPESCRIPT_TARGET]), fail(2, [HELPDESK_REFUSAL_LINE.replace("--backend typescript", "--backend python")]));
});

// ── render ────────────────────────────────────────────────────────────────────────────────────────────

test("render: each target's files and stubs, with and without --ui", () => {
  for (const specPath of [HOOKS, join(repo, "targets", "orders", "spec.json")]) {
    const spec = readSpec(specPath);
    const model = buildApiModel(spec);
    const ts = through(specPath);
    assert.deepEqual([...ts.files], [...renderBackend(model)], `${specPath}: TypeScript files`);
    assert.deepEqual([...ts.stubs], [...renderCustomStubs(model)], `${specPath}: TypeScript stubs`);
    const tsUi = through(specPath, ["--ui", "shop"]);
    const want = renderBackend(model);
    for (const [p, t] of renderWeb(model, "shop", spec.checks, spec.ui)) want.set(p, t);
    assert.deepEqual([...tsUi.files], [...want], `${specPath}: TypeScript --ui files`);
    const py = through(specPath, ["--backend", "python"]);
    assert.deepEqual([...py.files], [...renderPythonBackend(model, { checks: spec.checks, uiOptions: spec.ui })], `${specPath}: Python files`);
    assert.deepEqual([...py.stubs], [...renderPythonCustomStubs(model)], `${specPath}: Python stubs`);
    const pyUi = through(specPath, ["--backend", "python", "--ui", "shop"]);
    assert.deepEqual([...pyUi.files], [...renderPythonBackend(model, { ui: "shop", checks: spec.checks, uiOptions: spec.ui })], `${specPath}: Python --ui files`);
  }
});

test("render: a thrown error is exit 2 with its message; output that differs between two renders throws", () => {
  const args = parseArgs(["spec.json", "out", "--backend", "python"]);
  assert.ok(args.ok);
  const bad = plain({ name: "ThingCustom", path: "things" }) as unknown as ApiSpec;
  const r = render(bad, buildApiModel(bad), args.value);
  assert.ok(!r.ok);
  assert.equal(r.exit, 2);
  assert.equal(r.stdout.length, 1);
  assert.match(r.stdout[0]!, /^- ThingCustom: its Python module would be thing_custom/);
  const spec = plain() as unknown as ApiSpec;
  const model = buildApiModel(spec);
  const throwing: BackendTarget = { ...TYPESCRIPT_TARGET, render: () => { throw new Error("cannot render this"); } };
  assert.deepEqual(render(spec, model, { ...args.value, target: throwing }), fail(2, ["- cannot render this"]));
  const stubless: BackendTarget = { ...TYPESCRIPT_TARGET, stubs: () => { throw new Error("no stubs"); } };
  assert.deepEqual(render(spec, model, { ...args.value, target: stubless }), fail(2, ["- no stubs"]));
  let n = 0;
  const flaky: BackendTarget = { ...TYPESCRIPT_TARGET, render: () => new Map([["main.txt", `run ${n++}\n`]]) };
  assert.throws(() => render(spec, model, { ...args.value, target: flaky }), /^Error: rendering is not deterministic$/);
});

// ── vendorTarball ─────────────────────────────────────────────────────────────────────────────────────

test("vendorTarball: the checked kit tarball with --ui and a kit that ships one; a bad one is exit 2", () => {
  const args = parseArgs(["spec.json", "out"]);
  assert.ok(args.ok);
  const spec = plain() as unknown as ApiSpec;
  withEnv("PFU_TARBALL", undefined, () => {
    assert.deepEqual(vendorTarball(spec, args.value), { ok: true, value: undefined }, "no --ui: none");
    const pfu = vendorTarball(spec, { ...args.value, ui: "app" });
    assert.ok(pfu.ok && Buffer.isBuffer(pfu.value) && pfu.value.equals(readFileSync(REPO_PFU_TARBALL)));
    assert.deepEqual(vendorTarball({ ...spec, ui: { kit: "shadcn" } }, { ...args.value, ui: "app" }), { ok: true, value: undefined }, "shadcn ships none");
  });
  const bad = join(scratch(), "bad.tgz");
  writeFileSync(bad, "not the tarball");
  withEnv("PFU_TARBALL", bad, () => {
    const error = readPfuTarball(bad);
    assert.ok("error" in error);
    assert.deepEqual(vendorTarball(spec, { ...args.value, ui: "app" }), fail(2, [`- ${error.error}`]));
    assert.deepEqual(vendorTarball(spec, args.value), { ok: true, value: undefined }, "without --ui the tarball is never read");
  });
  withEnv("PFU_TARBALL", join(scratch(), "missing.tgz"), () => {
    const r = vendorTarball(spec, { ...args.value, ui: "app" });
    assert.ok(!r.ok && r.exit === 2 && r.stdout.length === 1);
  });
});

// ── validateChecks ────────────────────────────────────────────────────────────────────────────────────

const CHECKS_NO_UI = "- checks: the spec has checks, which are written into the app's stepper site as workflows; build with --ui <name>, or leave checks out.";
const never = async (): Promise<never> => {
  throw new Error("the stepper should not be asked");
};

test("validateChecks: no checks pass without the stepper; checks without --ui are exit 2", async () => {
  const h = through(HOOKS);
  assert.deepEqual(await validateChecks(h.files, h.spec, h.args, never), { ok: true, value: undefined });
  const c = through(CHECKS);
  assert.deepEqual(await validateChecks(c.files, c.spec, c.args, never), fail(2, [CHECKS_NO_UI]));
  const empty = { ...h.spec, checks: [] };
  assert.deepEqual(await validateChecks(h.files, empty, h.args, never), { ok: true, value: undefined });
});

test("validateChecks: the stepper's issues are today's checks[i] lines (exit 2); a stepper that cannot run is exit 3", async () => {
  const c = through(CHECKS, ["--ui", "shop"]);
  let asked: { siteDir: string; workflows: string[]; existed: boolean[] } | undefined;
  const r = await validateChecks(c.files, c.spec, c.args, async (o) => {
    asked = { siteDir: o.siteDir ?? "", workflows: o.workflows, existed: o.workflows.map((w) => existsSync(w)) };
    return { reports: [{ path: o.workflows[0]!, ok: false, warnings: [], errors: [
      { path: "steps[0].extra.titel", code: "unknown_param", message: "no param titel", severity: "error", fix: "use title", did_you_mean: ["title"] },
      { path: "steps[0].extra.title", code: "missing_param", message: "title is required", severity: "error" },
      { path: "", code: "bad_block", message: "no such block", severity: "error", see: "blocks" },
    ] }] };
  });
  assert.deepEqual(r, fail(2, [
    '- checks[0] "smoke": steps[0].extra.titel unknown_param: no param titel; fix: use title',
    '- checks[0] "smoke": bad_block: no such block; see book blocks',
  ]));
  assert.ok(asked);
  assert.deepEqual(asked.existed, [true], "the workflow is written before the stepper is asked");
  assert.ok(asked.workflows[0]!.endsWith(join("stepper-site", "stepper", "sites", "shop", "workflows", "shop_check_smoke.json")), asked.workflows[0]);
  assert.ok(asked.siteDir.endsWith("stepper-site"));
  assert.equal(existsSync(dirname(asked.siteDir)), false, "the scratch folder is removed");
  const clean = await validateChecks(c.files, c.spec, c.args, async (o) => ({ reports: o.workflows.map((w) => ({ path: w, ok: true, errors: [], warnings: [] })) }));
  assert.deepEqual(clean, { ok: true, value: undefined });
  const down = await validateChecks(c.files, c.spec, c.args, async () => {
    throw new Error("STEPPER_DIR /nowhere is not a folder");
  });
  assert.deepEqual(down, fail(3, [], ["GATE FAILED (stepper validate): STEPPER_DIR /nowhere is not a folder"]));
  const odd = await validateChecks(c.files, c.spec, c.args, async () => {
    throw "not an Error";
  });
  assert.deepEqual(odd, fail(3, [], ["GATE FAILED (stepper validate): not an Error"]));
});

// ── plan, apply ───────────────────────────────────────────────────────────────────────────────────────

test("plan and apply: the tarball is a generated file; apply returns the wrote stub: and note: lines", () => {
  const h = through(HOOKS);
  put(h.args.outDir, { "src/server/gone.custom.ts": "export {};\n" });
  const tarball = Buffer.from("tarball bytes");
  const p = plan(h.files, tarball, h.stubs, h.args);
  assert.ok(p.ok, JSON.stringify(p));
  assert.ok(Buffer.from(p.value.generated.get(`vendor/${PFU_TARBALL_NAME}`)!).equals(tarball));
  assert.deepEqual(p.value.plan.write, [...p.value.generated.keys()].sort());
  assert.ok(h.stubs.size > 0, "hooks.spec.json asks for custom files");
  const a = apply(p.value, h.stubs, h.args);
  assert.deepEqual(a, { ok: true, value: { lines: [...[...h.stubs.keys()].sort().map((s) => `wrote stub: ${s}`), NOTE("src/server/gone.custom.ts")] } });
  for (const [path, text] of h.files) assert.equal(readFileSync(join(h.args.outDir, path), "utf8"), text, path);
  // A second run: nothing refused, no stub written again, the note stays.
  const again = plan(h.files, tarball, h.stubs, h.args);
  assert.ok(again.ok);
  assert.deepEqual(apply(again.value, h.stubs, h.args), { ok: true, value: { lines: [NOTE("src/server/gone.custom.ts")] } });
  // No tarball: none is planned.
  const none = plan(h.files, undefined, h.stubs, h.args);
  assert.ok(none.ok && !none.value.generated.has(`vendor/${PFU_TARBALL_NAME}`));
});

test("plan: a hand edit is exit 4 with today's line, and --force writes over it", () => {
  const h = through(HOOKS);
  const first = plan(h.files, undefined, h.stubs, h.args);
  assert.ok(first.ok);
  assert.ok(apply(first.value, h.stubs, h.args).ok);
  writeFileSync(join(h.args.outDir, "package.json"), "edited by hand\n");
  assert.deepEqual(plan(h.files, undefined, h.stubs, h.args), fail(4, [
    "- package.json was edited since the last generation: pass --force to overwrite it, or list it in .codegen-keep to keep it as it is",
  ]));
  const forced = plan(h.files, undefined, h.stubs, { ...h.args, force: true });
  assert.ok(forced.ok && forced.value.plan.write.includes("package.json"));
});

test("apply: a file changed after the plan is exit 4 with one line, and nothing is written", () => {
  const h = through(HOOKS);
  const p = plan(h.files, undefined, h.stubs, h.args);
  assert.ok(p.ok);
  const first = p.value.plan.write[0]!;
  put(h.args.outDir, { [first]: "written after the plan\n" });
  const a = apply(p.value, h.stubs, h.args);
  assert.deepEqual(a, fail(4, [`- applyRegen: ${first} changed since the plan was made; generate again`]));
  assert.equal(existsSync(join(h.args.outDir, ".codegen-manifest.json")), false);
});

// ── gate ──────────────────────────────────────────────────────────────────────────────────────────────

test("gate (TypeScript): today's steps in order, in the app folder, and today's ok lines", () => {
  const h = through(HOOKS);
  const out = h.args.outDir;
  const n = h.model.resources.length;
  const tsc = join(out, "node_modules", ".bin", "tsc");
  const ok = recorder();
  assert.deepEqual(gate(h.model, [], h.args, ok.runner), { ok: true, value: { okLine: `ok: ${n} resources, strict tsc clean, generated tests passed -> ${out}` } });
  assert.deepEqual(ok.calls.map((c) => [c.step, c.command, c.args]), [
    ["npm install", "npm", ["install", "--no-audit", "--no-fund"]],
    ["drizzle-kit", "npm", ["run", "db:generate"]],
    ["tsc", tsc, ["-p", "tsconfig.json"]],
    ["generated tests", process.execPath, ["--test", "test/**/*.test.ts"]],
  ]);
  for (const c of ok.calls) assert.equal(c.cwd, out, c.step);
  const ui = recorder();
  assert.deepEqual(gate(h.model, [], { ...h.args, ui: "shop" }, ui.runner), { ok: true, value: { okLine: `ok: ${n} resources, UI "shop" built, strict tsc clean (server and web), generated tests passed -> ${out}` } });
  assert.deepEqual(ui.calls.map((c) => [c.step, c.command, c.args]), [
    ["npm install", "npm", ["install", "--no-audit", "--no-fund"]],
    ["drizzle-kit", "npm", ["run", "db:generate"]],
    ["tsc", tsc, ["-p", "tsconfig.json"]],
    ["tsc (web)", tsc, ["-p", "tsconfig.web.json"]],
    ["vite build", "npm", ["run", "build"]],
    ["generated tests", process.execPath, ["--test", "test/**/*.test.ts"]],
  ]);
});

test("gate (TypeScript): the generated tests run without PGLITE_DATA_DIR; the other steps keep the environment", () => {
  const h = through(HOOKS);
  withEnv("PGLITE_DATA_DIR", "/tmp/somewhere", () => {
    const rec = recorder();
    assert.ok(gate(h.model, [], h.args, rec.runner).ok);
    for (const c of rec.calls) assert.equal(c.env.PGLITE_DATA_DIR, c.step === "generated tests" ? undefined : "/tmp/somewhere", c.step);
  });
});

test("gate (TypeScript): the first failing step is exit 3 with today's GATE FAILED text, and nothing runs after it", () => {
  const h = through(HOOKS);
  const failing = recorder((step) => (step === "drizzle-kit" ? { status: 1, stdout: "out\n", stderr: "err\n" } : {}));
  assert.deepEqual(gate(h.model, [], h.args, failing.runner), fail(3, [], ["GATE FAILED (drizzle-kit):\nout\nerr\n"]));
  assert.deepEqual(failing.calls.map((c) => c.step), ["npm install", "drizzle-kit"]);
  const killed = recorder((step) => (step === "npm install" ? { status: null, signal: "SIGKILL" } : {}));
  assert.deepEqual(gate(h.model, [], h.args, killed.runner), fail(3, [], ["GATE FAILED (npm install):\nkilled by SIGKILL\n"]));
  const missing = recorder((step) => (step === "tsc" ? { status: null, error: new Error("spawnSync tsc ENOENT") } : {}));
  assert.deepEqual(gate(h.model, [], h.args, missing.runner), fail(3, [], ["GATE FAILED (tsc):\nspawnSync tsc ENOENT\n"]));
});

test("gate (TypeScript): a custom file exporting a handler the spec never calls fails before npm install", () => {
  const h = through(HELPDESK);
  put(h.args.outDir, { "src/server/ticket.custom.ts": "export async function escalate(row: unknown) { return row; }\nexport async function cancel(row: unknown) { return row; }\n" });
  const rec = recorder();
  const r = gate(h.model, [], h.args, rec.runner);
  assert.ok(!r.ok);
  assert.equal(r.exit, 3);
  assert.deepEqual(r.stdout, []);
  assert.equal(r.stderr.length, 1);
  assert.match(r.stderr[0]!, /^GATE FAILED \(custom exports\):\n- src\/server\/ticket\.custom\.ts exports cancel/);
  assert.deepEqual(rec.calls, [], "npm install never ran");
});

/** The Python gate's calls, recorded; every interpreter answers "3.13" unless `answer` says otherwise. */
function pythonGate(ui: string | undefined, notes: string[] = [], answer: Parameters<typeof recorder>[0] = () => ({})) {
  const h = through(HOOKS, ["--backend", "python", ...(ui ? ["--ui", ui] : [])]);
  const rec = recorder((step, command, args) => ({ stdout: "3.13\n", ...answer(step, command, args) }));
  const r = withEnv("CODEGEN_PYTHON", "/no/such/python3.13", () => gate(h.model, notes, h.args, rec.runner));
  return { h, r, calls: rec.calls };
}

test("gate (Python): today's steps in order, and today's ok lines", () => {
  for (const ui of [undefined, "shop"]) {
    const { h, r, calls } = pythonGate(ui);
    const out = h.args.outDir;
    const n = h.model.resources.length;
    const okLine = ui
      ? `ok: ${n} resources, UI "${ui}" built, Python backend, ruff and strict mypy clean, web and generated tests passed -> ${out}`
      : `ok: ${n} resources, Python backend, ruff and strict mypy clean, generated tests passed -> ${out}`;
    assert.deepEqual(r, { ok: true, value: { okLine } });
    const venv = join(out, ".venv", "bin", "python");
    const tsc = join(out, "node_modules", ".bin", "tsc");
    const version = ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"];
    assert.deepEqual(calls.map((c) => [c.step, c.command, c.args]), [
      ["python venv", "/no/such/python3.13", version],
      ["python venv", "/no/such/python3.13", ["-m", "venv", "--clear", ".venv"]],
      ["pip install", venv, ["-m", "pip", "install", "--no-input", "-q", "-r", "requirements.txt"]],
      ["alembic", venv, ["-m", "alembic", "upgrade", "head"]],
      ["alembic", venv, ["-m", "alembic", "check"]],
      ["ruff", venv, ["-m", "ruff", "check", "."]],
      ["mypy", venv, ["-m", "mypy"]],
      ...(ui
        ? [
            ["npm install", "npm", ["install", "--no-audit", "--no-fund"]],
            ["tsc (web)", tsc, ["-p", "tsconfig.web.json"]],
            ["vite build", "npm", ["run", "build"]],
            ["web tests", process.execPath, ["--test", "test/**/*.test.ts"]],
          ]
        : []),
      ["pytest", venv, ["-m", "pytest", "-q"]],
    ]);
    for (const c of calls) assert.equal(c.cwd, out, c.step);
    // The Python steps never see the person's database and write no bytecode; the web steps keep the environment.
    for (const c of calls) {
      const python = c.command !== "npm" && c.command !== tsc && c.command !== process.execPath;
      assert.equal(c.env.PYTHONDONTWRITEBYTECODE, python ? "1" : process.env.PYTHONDONTWRITEBYTECODE, c.step);
    }
    // Alembic runs on a scratch database, removed when the gate returns.
    const alembic = calls.filter((c) => c.step === "alembic");
    const db = alembic[0]!.env.SQLITE_PATH!;
    assert.ok(db.endsWith("scratch.sqlite"), db);
    for (const c of alembic) assert.equal(c.env.SQLITE_PATH, db);
    assert.equal(existsSync(dirname(db)), false, "the scratch folder is removed");
    for (const c of calls.filter((c) => c.step !== "alembic")) assert.equal(c.env.SQLITE_PATH, c.command === "npm" || c.command === tsc || c.command === process.execPath ? process.env.SQLITE_PATH : undefined, c.step);
  }
});

test("gate (Python): orphaned custom files are left out of ruff and mypy", () => {
  const { r, calls } = pythonGate(undefined, ["server/old_custom.py", "src/server/old.custom.ts", "server/a.b_custom.py"]);
  assert.ok(r.ok);
  const args = (step: string) => calls.find((c) => c.step === step)!.args;
  assert.deepEqual(args("ruff"), ["-m", "ruff", "check", ".", "--extend-exclude", "server/old_custom.py", "--extend-exclude", "server/a.b_custom.py"]);
  assert.deepEqual(args("mypy"), ["-m", "mypy", "--exclude", "^server/old_custom\\.py$", "--exclude", "^server/a\\.b_custom\\.py$"]);
});

test("gate (Python): a schema change gets a new Alembic revision; another alembic check failure fails the gate", () => {
  let detected = false;
  const changed = pythonGate(undefined, [], (step, _command, args) => {
    if (step !== "alembic" || !args.includes("check") || detected) return {};
    detected = true;
    return { status: 1, stdout: "", stderr: "New upgrade operations detected: [...]" };
  });
  assert.ok(changed.r.ok, JSON.stringify(changed.r));
  assert.deepEqual(changed.calls.filter((c) => c.step === "alembic").map((c) => c.args.slice(2)), [["upgrade", "head"], ["check"], ["revision", "--autogenerate", "-m", "schema"], ["upgrade", "head"], ["check"]]);
  const broken = pythonGate(undefined, [], (step, _command, args) => (step === "alembic" && args.includes("check") ? { status: 255, stdout: "", stderr: "FAILED: no database\n" } : {}));
  assert.deepEqual(broken.r, fail(3, [], ["GATE FAILED (alembic):\nFAILED: no database\n"]));
  assert.equal(broken.calls.at(-1)!.args.at(-1), "check", "nothing runs after it");
});

test("gate (Python): an interpreter that cannot run, or is not 3.13, fails as python venv with today's words", () => {
  const missing = pythonGate(undefined, [], (step, command) => (command === "/no/such/python3.13" ? { status: null, error: new Error("spawnSync /no/such/python3.13 ENOENT"), stdout: "" } : {}));
  assert.deepEqual(missing.r, fail(3, [], [
    "GATE FAILED (python venv):\ncould not run /no/such/python3.13 (CODEGEN_PYTHON, default python3.13): spawnSync /no/such/python3.13 ENOENT\nThe gate needs Python 3.13: install it, or set CODEGEN_PYTHON to a Python 3.13 interpreter.",
  ]));
  assert.equal(missing.calls.length, 1);
  const old = pythonGate(undefined, [], (step, command) => (command === "/no/such/python3.13" ? { stdout: "3.12\n" } : {}));
  assert.deepEqual(old.r, fail(3, [], [
    "GATE FAILED (python venv):\n/no/such/python3.13 (CODEGEN_PYTHON, default python3.13) is Python 3.12; the gate needs Python 3.13: set CODEGEN_PYTHON to a Python 3.13 interpreter.",
  ]));
  const failing = pythonGate(undefined, [], (step) => (step === "pip install" ? { status: 1, stdout: "no network\n" } : {}));
  assert.deepEqual(failing.r, fail(3, [], ["GATE FAILED (pip install):\nno network\n"]));
  assert.equal(failing.calls.at(-1)!.step, "pip install");
});

test("gate (Python): an existing Python 3.13 .venv is reused", () => {
  const h = through(HOOKS, ["--backend", "python"]);
  put(h.args.outDir, { ".venv/bin/python": "" });
  const rec = recorder(() => ({ stdout: "3.13\n" }));
  assert.ok(gate(h.model, [], h.args, rec.runner).ok);
  assert.deepEqual(rec.calls.slice(0, 2).map((c) => [c.step, c.command, c.args[0]]), [
    ["python venv", join(h.args.outDir, ".venv", "bin", "python"), "-c"],
    ["pip install", join(h.args.outDir, ".venv", "bin", "python"), "-m"],
  ]);
});

// ── scaffold mode ─────────────────────────────────────────────────────────────────────────────────────

test("parseArgs: --scaffold is accepted once, in any place, and is off by default", () => {
  const on = parseArgs(["spec.json", "out", "--scaffold", "--ui", "shop"]);
  assert.ok(on.ok && on.value.scaffold === true && on.value.ui === "shop");
  assert.ok(parseArgs(["spec.json", "out"]).ok && (parseArgs(["spec.json", "out"]) as { value: { scaffold: boolean } }).value.scaffold === false);
  assert.equal(parseArgs(["spec.json", "out", "--scaffold", "--scaffold"]).ok, false);
});

test("render with scaffold writes SCAFFOLD.md, a map of the app, and without it writes none", () => {
  const h = through(HOOKS);
  assert.equal(h.files.has("SCAFFOLD.md"), false);
  const s = render(h.spec, h.model, { ...h.args, scaffold: true });
  assert.ok(s.ok);
  const map = s.value.files.get("SCAFFOLD.md")!;
  assert.match(map, /the code is yours now/);
  assert.match(map, /npm start/);
  for (const r of h.model.resources) assert.ok(map.includes(r.path), `${r.path} is named`);
  assert.ok(map.split("\n").length < 60, "a page");
});

test("gate (TypeScript) in scaffold mode: a tsc failure is a warning, a test failure still stops the build", () => {
  const h = through(HOOKS);
  const scaffold = { ...h.args, scaffold: true };
  const typeError = recorder((step) => (step === "tsc" ? { status: 2, stdout: "src/a.ts(1,1): error TS2322: bad\n" } : {}));
  const r = gate(h.model, [], scaffold, typeError.runner);
  assert.ok(r.ok);
  assert.match(r.value.okLine, /^ok \(scaffold\): .*1 warning\(s\)/);
  assert.match(r.value.warnings![0]!, /warning \(tsc\).*TS2322/s);
  assert.ok(typeError.calls.some((c) => c.step === "generated tests"), "the tests still ran after the warning");
  const testFails = recorder((step) => (step === "generated tests" ? { status: 1, stdout: "not ok 1\n" } : {}));
  assert.deepEqual(gate(h.model, [], scaffold, testFails.runner), fail(3, [], ["GATE FAILED (generated tests):\nnot ok 1\n"]));
  const dbFails = recorder((step) => (step === "drizzle-kit" ? { status: 1, stderr: "boom\n" } : {}));
  assert.equal(gate(h.model, [], scaffold, dbFails.runner).ok, false);
  const strict = recorder((step) => (step === "tsc" ? { status: 2, stdout: "x\n" } : {}));
  assert.equal(gate(h.model, [], h.args, strict.runner).ok, false);
});
