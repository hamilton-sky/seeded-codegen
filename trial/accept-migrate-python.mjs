// Safe migrations on the Python backend: an app in use survives the same spec changes the TypeScript leg makes.
// usage: node trial/accept-migrate-python.mjs   (after npm run build; `node trial/accept-migrate.mjs --backend python` runs it)
//   Needs the network for pip (and no credentials) and a Python 3.13 (CODEGEN_PYTHON). The planner is the same one the
//   TypeScript backend uses; what differs is how the SQL is written (Alembic's autogenerate, migrations/hints.py,
//   server/schema.py rebuilding a SQLite table), so each scenario reads the real SQLite file.
// In out/accept-migrate-python/ (removed first), one app with a SQLITE_PATH, built with `dist/backend/build.js --backend python`
// and started for real:
//   1. v1: build, start, seed 3 rows over HTTP.
//   2. v2, safe: rename a field with renamedFrom and add one. Rebuild, restart: the rows are intact and the renamed column
//      holds the old values.
//   3. v3 drops a column: exit 7, the planner's refusal line, nothing recorded.
//   4. v3 with "deprecated": true on it: ok, the database still holds every value, the API no longer shows the field.
//   5. v4 drops it with --allow-destructive: ok, the column is gone, the other columns' data is kept.
// Last line: "accept:migrate (python): ok — ..." (exit 0) or "accept:migrate (python): FAILED — <why>" (exit 1).
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "out", "accept-migrate-python");
const app = join(out, "app");
const dbFile = join(out, "data.sqlite");
const buildCli = join(repo, "dist", "backend", "build.js");
const TIMEOUT = 15 * 60_000;
const passed = [];

const fail = (why) => {
  console.log(`accept:migrate (python): FAILED — ${why}`);
  process.exit(1);
};
const check = (cond, why) => {
  if (!cond) fail(why);
};
const ok = (n, text) => {
  passed.push(n);
  console.log(`ok ${n} - ${text}`);
};

if (!existsSync(buildCli)) fail(`${buildCli} is missing: run npm run build first`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const op = ["create", "list", "get", "replace", "update", "delete"];
const ticket = (fields) => ({ resources: [{ name: "Ticket", path: "tickets", fields, refs: [], operations: op, filters: [], counters: [] }] });
const TITLE = { name: "title", type: "string" };
const NOTES = { name: "notes", type: "string", optional: true };
const SEV = { name: "severity", type: "integer", default: 1 };
const ASSIGNEE = { name: "assignee", type: "string", optional: true };
const v1 = ticket([TITLE, NOTES, SEV]);
const v2 = ticket([{ name: "subject", type: "string", renamedFrom: "title" }, NOTES, SEV, ASSIGNEE]);
const v3drop = ticket([{ name: "subject", type: "string" }, SEV, ASSIGNEE]);
const v3deprecated = ticket([{ name: "subject", type: "string" }, { ...NOTES, deprecated: true }, SEV, ASSIGNEE]);
const specFile = (name, spec) => {
  const p = join(out, `${name}.spec.json`);
  writeFileSync(p, JSON.stringify(spec, null, 2));
  return p;
};
const build = (name, spec, ...flags) => spawnSync(process.execPath, [buildCli, specFile(name, spec), app, "--backend", "python", ...flags], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });

/** Starts the app on a free port against the SQLite file (it applies the migrations when it starts); { port, stop }. */
async function start() {
  const port = await new Promise((resolve) => {
    const s = createServer().listen(0, () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const child = spawn(join(app, ".venv", "bin", "python"), ["-m", "server.main"], { cwd: app, env: { ...process.env, PORT: String(port), SQLITE_PATH: dbFile, PYTHONDONTWRITEBYTECODE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (child.exitCode !== null) fail(`the app exited ${child.exitCode} on start:\n${log}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/tickets`)).status < 500) break;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return {
    port,
    stop: () =>
      new Promise((resolve) => {
        child.once("exit", resolve);
        child.kill();
      }),
  };
}
const sql = (text) => {
  const db = new DatabaseSync(dbFile);
  try {
    return db.prepare(text).all();
  } finally {
    db.close();
  }
};
const get = async (server) => (await fetch(`http://127.0.0.1:${server.port}/tickets`)).json();

// ---- 1. v1
{
  const b = build("v1", v1);
  check(b.status === 0, `1: v1 build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  check(existsSync(join(app, ".codegen", "applied-spec.json")), "1: the build did not record .codegen/applied-spec.json");
  const server = await start();
  for (const [i, title] of ["printer jam", "login loop", "slow search"].entries()) {
    const res = await fetch(`http://127.0.0.1:${server.port}/tickets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, notes: `note ${i}`, severity: i + 1 }) });
    check(res.status === 201, `1: seeding "${title}" gave ${res.status}`);
  }
  await server.stop();
  ok(1, "v1 built and seeded 3 rows");
}

// ---- 2. v2: rename + add keeps the data
{
  const b = build("v2", v2);
  check(b.status === 0, `2: v2 build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  check(/rename column Ticket\.title -> Ticket\.subject/.test(b.stdout), `2: the plan should say the rename:\n${b.stdout}`);
  const server = await start();
  const rows = await get(server);
  await server.stop();
  const subjects = rows.map((r) => r.subject).sort();
  check(JSON.stringify(subjects) === JSON.stringify(["login loop", "printer jam", "slow search"]), `2: the renamed column must hold the old values, got ${JSON.stringify(subjects)}`);
  check(rows.every((r) => "assignee" in r && r.assignee === null && r.notes?.startsWith("note")), `2: the added column is null, the others kept: ${JSON.stringify(rows[0])}`);
  ok(2, `title -> subject renamed and "assignee" added: ${rows.length} rows intact`);
}

// ---- 3. dropping notes is refused
{
  const before = readFileSync(join(app, ".codegen", "applied-spec.json"), "utf8");
  const b = build("v3-drop", v3drop);
  check(b.status === 7, `3: the drop should exit 7, got ${b.status}:\n${b.stdout}\n${b.stderr}`);
  check(/Ticket\.notes would be dropped/.test(b.stdout) && /deprecated/.test(b.stdout), `3: the refusal should name the field and the way on:\n${b.stdout}`);
  check(readFileSync(join(app, ".codegen", "applied-spec.json"), "utf8") === before, "3: a refused build changed the recorded spec");
  ok(3, "dropping notes is refused: exit 7, the expand/contract advice, nothing recorded");
}

// ---- 4. deprecated keeps the data and leaves the API
{
  const b = build("v3-deprecated", v3deprecated);
  check(b.status === 0, `4: the deprecated build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  const server = await start();
  const rows = await get(server);
  await server.stop();
  check(rows.length === 3 && rows.every((r) => !("notes" in r)), `4: a deprecated field must leave the API's rows, got ${JSON.stringify(rows[0])}`);
  const kept = sql("select count(notes) as n from tickets")[0].n;
  check(kept === 3, `4: the notes column should still hold 3 values, holds ${kept}`);
  ok(4, `"deprecated": true keeps the column and its ${kept} values, and the field is gone from the API`);
}

// ---- 5. dropping it for good needs --allow-destructive
{
  const b = build("v4-drop", v3drop, "--allow-destructive");
  check(b.status === 0, `5: the allowed drop exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  const server = await start();
  const rows = await get(server);
  await server.stop();
  const cols = sql("pragma table_info(tickets)").map((r) => r.name);
  check(!cols.includes("notes"), `5: notes should be gone, columns: ${cols.join(", ")}`);
  check(rows.length === 3 && rows.every((r) => typeof r.subject === "string" && typeof r.severity === "number"), `5: the other data must stay: ${JSON.stringify(rows)}`);
  ok(5, `--allow-destructive dropped notes; ${rows.length} rows and their other columns are intact`);
}

console.log(`accept:migrate (python): ok — scenarios ${passed.join(", ")} pass`);
