// Safe migrations (WP3.3) in one command: an app in use survives four spec changes.
// usage: node trial/accept-migrate.mjs [--strict]   (after npm run build; npm run accept:migrate does both)
//   Needs the network for `npm install` (and no credentials). TypeScript backend only; the Python leg is WP3.4.
// In out/accept-migrate/ (removed first), one app with a PGLITE_DATA_DIR, built with `dist/backend/build.js` (the
// pipeline's migration step) and started for real:
//   1. v1: build, start, seed 3 rows over HTTP.
//   2. v2, safe: add a field and rename another with renamedFrom. Rebuild, restart: the rows are intact, the renamed
//      column holds the old values, drizzle/ has a rename migration and an add migration, and drizzle-kit never prompted.
//   3. v3 drops a column: exit 7, the plan's refusal line, nothing changed on disk.
//   4. v3 with "deprecated": true on it: ok, and the database still holds every value of it.
//   5. v4 drops it with --allow-destructive: ok, the column is gone, the other columns' data is kept.
//   6. Delete a file in drizzle/: the layout check exits 5 naming it, and so does a build.
//   8. Naming an existing database (Resource.table, Field.column, Ref.column, Resource.id.column) on an app that holds rows:
//      the tables and columns are renamed in place by one rename migration, the rows, the unique and the foreign key survive,
//      and the app answers the same rows through the API.
//   7. A second app: rename a resource (its table), and fields that carry a unique, checks, a foreign key and a generated
//      column. The renames are the ONLY migration written (the patched snapshot leaves drizzle-kit nothing to add), and
//      the rows survive.
// Last line: "accept:migrate: ok — ..." (exit 0) or "accept:migrate: FAILED — <why>" (exit 1).
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// `--backend python` runs the Python leg (trial/accept-migrate-python.mjs) instead.
const backendAt = process.argv.indexOf("--backend");
if (backendAt !== -1) {
  if (process.argv[backendAt + 1] !== "python" && process.argv[backendAt + 1] !== "typescript") {
    console.log('accept:migrate: FAILED — --backend takes "typescript" or "python"');
    process.exit(1);
  }
  if (process.argv[backendAt + 1] === "python") {
    await import("./accept-migrate-python.mjs");
    process.exit(0);
  }
}
const strict = process.argv.includes("--strict");
const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "out", "accept-migrate");
const app = join(out, "app");
const data = join(out, "pgdata");
const cli = join(repo, "dist", "migrate", "cli.js");
const layoutCli = join(repo, "dist", "backend", "check-layout.js");
const buildCli = join(repo, "dist", "backend", "build.js");
const TIMEOUT = 15 * 60_000;
const pending = [];
const passed = [];

function fail(why) {
  console.log(`accept:migrate: FAILED — ${why}`);
  process.exit(1);
}
function check(cond, why) {
  if (!cond) fail(why);
}
function ok(n, text) {
  passed.push(n);
  console.log(`ok ${n} - ${text}`);
}

if (!existsSync(cli)) fail(`${cli} is missing: run npm run build first (npm run accept:migrate does)`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ---- the specs
const op = ["create", "list", "get", "replace", "update", "delete"];
const ticket = (fields) => ({ resources: [{ name: "Ticket", path: "tickets", fields, refs: [], operations: op, filters: [], counters: [] }] });
const TITLE = { name: "title", type: "string" };
const NOTES = { name: "notes", type: "string", optional: true };
const SEV = { name: "severity", type: "integer", default: 1 };
const v1 = ticket([TITLE, NOTES, SEV]);
const v2 = ticket([{ name: "subject", type: "string", renamedFrom: "title" }, NOTES, SEV, { name: "assignee", type: "string", optional: true }]);
const v2done = ticket([{ name: "subject", type: "string" }, NOTES, SEV, { name: "assignee", type: "string", optional: true }]); // renamedFrom removed: it was consumed
const v3drop = ticket([{ name: "subject", type: "string" }, SEV, { name: "assignee", type: "string", optional: true }]);
const v3deprecated = ticket([{ name: "subject", type: "string" }, { ...NOTES, deprecated: true }, SEV, { name: "assignee", type: "string", optional: true }]);
const specFile = (name, spec) => {
  const p = join(out, `${name}.spec.json`);
  writeFileSync(p, JSON.stringify(spec, null, 2));
  return p;
};

const run = (args, extra = {}) => spawnSync(process.execPath, [cli, ...args], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20, env: { ...process.env, PGLITE_DATA_DIR: data }, ...extra });
const build = (name, spec, ...flags) => spawnSync(process.execPath, [buildCli, specFile(name, spec), app, ...flags], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20, env: { ...process.env, PGLITE_DATA_DIR: data } });

/** Starts the app on a free port against the data dir, returns { port, stop }. */
async function start() {
  const port = await new Promise((resolve) => {
    const s = createServer().listen(0, () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const child = spawn(process.execPath, ["src/server/main.ts"], { cwd: app, env: { ...process.env, PORT: String(port), PGLITE_DATA_DIR: data }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const deadline = Date.now() + 120_000;
  while (!log.includes("listening")) {
    if (child.exitCode !== null) fail(`the app exited at start:\n${log}`);
    if (Date.now() > deadline) fail(`the app did not start in 120s:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return { port, stop: () => new Promise((r) => (child.exitCode !== null ? r() : (child.once("exit", r), child.kill("SIGTERM")))) };
}

/** Rows from the database itself (the app must be stopped: PGlite takes the folder). */
function sql(query) {
  const script = `import { PGlite } from "@electric-sql/pglite"; const c = new PGlite(process.argv[2]); const r = await c.query(process.argv[3]); await c.close(); console.log(JSON.stringify(r.rows));`;
  const file = join(app, "node_modules", ".accept-sql.mjs");
  writeFileSync(file, script);
  const r = spawnSync(process.execPath, [file, data, query], { cwd: app, encoding: "utf8" });
  check(r.status === 0, `sql "${query}" failed: ${r.stderr}`);
  return JSON.parse(r.stdout.trim());
}

const listing = (dir) => (existsSync(dir) ? readdirSync(dir).sort() : []);
const sqlFilesOf = (dir) => listing(join(dir, "drizzle")).filter((f) => f.endsWith(".sql"));
const sqlFiles = () => listing(join(app, "drizzle")).filter((f) => f.endsWith(".sql"));

// ---- 1. v1
{
  const b = build("v1", v1);
  check(b.status === 0, `1: v1 build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  check(existsSync(join(app, ".codegen", "applied-spec.json")), "1: the build did not record .codegen/applied-spec.json");
  const server = await start();
  const seeded = [];
  for (const [i, title] of ["printer jam", "login loop", "slow search"].entries()) {
    const res = await fetch(`http://127.0.0.1:${server.port}/tickets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, notes: `note ${i}`, severity: i + 1 }) });
    check(res.status === 201, `1: seeding "${title}" gave ${res.status}`);
    seeded.push((await res.json()).id);
  }
  await server.stop();
  ok(1, `v1 built (${sqlFiles().join(", ")}) and seeded ${seeded.length} rows`);
}

// ---- 2. v2: add + rename keeps the data
{
  const plan = run(["plan", app, "--spec", specFile("v2", v2)]);
  check(plan.status === 0, `2: plan exited ${plan.status}:\n${plan.stdout}`);
  check(plan.stdout.includes("~ rename column Ticket.title -> Ticket.subject (keeps all values)"), `2: the plan does not show the rename:\n${plan.stdout}`);
  const b = build("v2", v2);
  check(b.status === 0, `2: v2 build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  const files = sqlFiles();
  check(files.length === 3 && /^0001_rename\.sql$/.test(files[1]), `2: drizzle/ should hold 0000, 0001_rename and one add migration; got ${files.join(", ")}`);
  const renameSql = readFileSync(join(app, "drizzle", files[1]), "utf8");
  check(renameSql.includes('RENAME COLUMN "title" TO "subject"'), `2: ${files[1]} lacks the RENAME COLUMN:\n${renameSql}`);
  const server = await start();
  const res = await fetch(`http://127.0.0.1:${server.port}/tickets`);
  const rows = await res.json();
  const list = Array.isArray(rows) ? rows : rows.items;
  await server.stop();
  check(list.length === 3, `2: expected 3 rows over HTTP, got ${list.length}`);
  const subjects = list.map((r) => r.subject).sort();
  check(JSON.stringify(subjects) === JSON.stringify(["login loop", "printer jam", "slow search"]), `2: renamed values lost: ${JSON.stringify(subjects)}`);
  check(list.every((r) => /^note \d$/.test(r.notes)), "2: notes lost");
  const cols = sql("select column_name from information_schema.columns where table_name = 'tickets' order by column_name").map((r) => r.column_name);
  check(!cols.includes("title") && cols.includes("subject") && cols.includes("assignee"), `2: columns are ${cols.join(", ")}`);
  ok(2, `v2 added "assignee" and renamed title -> subject: 3 rows intact over HTTP (${files.join(", ")})`);
}

// consume the renamedFrom: the next specs do not carry it (a note would say so)
{
  const again = run(["plan", app, "--spec", specFile("v2done", v2done)]);
  check(again.status === 0 && again.stdout.includes("no database changes"), `2b: the spec without renamedFrom should plan no changes:\n${again.stdout}`);
}

// ---- 3. v3 drops a column: exit 7
{
  const before = JSON.stringify([listing(join(app, "drizzle")), listing(join(app, "drizzle", "meta")), readFileSync(join(app, ".codegen-manifest.json"), "utf8")]);
  const b = build("v3-drop", v3drop);
  check(b.status === 7, `3: dropping a column should exit 7, got ${b.status}:\n${b.stdout}\n${b.stderr}`);
  check(b.stdout.includes('- Ticket.notes would be dropped. To keep the data, set "deprecated": true on the field now'), `3: the refusal line is missing:\n${b.stdout}`);
  const after = JSON.stringify([listing(join(app, "drizzle")), listing(join(app, "drizzle", "meta")), readFileSync(join(app, ".codegen-manifest.json"), "utf8")]);
  check(before === after, "3: a refused change must not touch the app");
  const pj = run(["plan", app, "--spec", specFile("v3-drop", v3drop), "--json"]);
  const parsed = JSON.parse(pj.stdout);
  check(pj.status === 7 && parsed.exitCode === 7 && parsed.ops.some((o) => o.kind === "drop_column" && o.class === "destructive"), `3: plan --json should exit 7 with the drop as a destructive op:\n${pj.stdout}`);
  const required = ticket([{ name: "subject", type: "string" }, NOTES, SEV, { name: "assignee", type: "string", optional: true }, { name: "region", type: "string" }]);
  const nd = run(["plan", app, "--spec", specFile("v3-required", required)]);
  check(nd.status === 7 && nd.stdout.includes("Ticket.region is required and has no default"), `3: a required field with no default should be refused:\n${nd.stdout}`);
  ok(3, "dropping notes is refused: exit 7, the expand/contract advice, nothing written; a required field with no default is refused too");
}

// ---- 4. v3 with deprecated: ok, data kept
{
  const b = build("v3-deprecated", v3deprecated);
  check(b.status === 0, `4: the deprecated build exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  const kept = sql("select count(notes)::int as n from tickets")[0].n;
  check(kept === 3, `4: the notes column should still hold 3 values, holds ${kept}`);
  // ... while the API no longer knows the field: not in a row, and a value sent for it is not stored
  const server = await start();
  const rows = await (await fetch(`http://127.0.0.1:${server.port}/tickets`)).json();
  check(rows.length === 3 && rows.every((r) => !("notes" in r)), `4: a deprecated field must leave the API's rows, got ${JSON.stringify(rows[0])}`);
  const made = await fetch(`http://127.0.0.1:${server.port}/tickets/${rows[0].id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ notes: "sneaky" }) });
  const row = await made.json();
  await server.stop();
  check(made.status < 500 && !("notes" in row), `4: changing a deprecated field: ${made.status} ${JSON.stringify(row)}`);
  const stored = sql("select count(notes)::int as n from tickets")[0].n;
  check(stored === 3, `4: a value sent for a deprecated field must not be stored, the column holds ${stored} values`);
  ok(4, `"deprecated": true keeps the column and its ${kept} values, and the field is gone from the API`);
}

// ---- 5. v4 drops it with --allow-destructive
{
  const b = build("v4-drop", v3drop, "--allow-destructive");
  check(b.status === 0, `5: the allowed drop exited ${b.status}:\n${b.stdout}\n${b.stderr}`);
  await (await start()).stop(); // the app applies drizzle/ when it starts
  const cols = sql("select column_name from information_schema.columns where table_name = 'tickets'").map((r) => r.column_name);
  check(!cols.includes("notes"), `5: notes should be gone, columns: ${cols.join(", ")}`);
  const subjects = sql("select subject from tickets order by subject").map((r) => r.subject);
  check(subjects.length === 3, `5: the other data must stay, got ${JSON.stringify(subjects)}`);
  ok(5, `--allow-destructive dropped notes; ${subjects.length} rows and their other columns are intact`);
}

// ---- 6. a deleted migration is exit 5
{
  const name = sqlFiles()[1];
  const file = join(app, "drizzle", name);
  const keep = readFileSync(file);
  rmSync(file);
  const h = spawnSync(process.execPath, [cli, "history", app], { encoding: "utf8" });
  check(h.status === 5 && h.stdout.includes(`drizzle/${name}`), `6: "migrate history" should exit 5 naming the deleted migration, got ${h.status}:\n${h.stdout}`);
  const layout = spawnSync(process.execPath, [layoutCli, app], { encoding: "utf8" });
  // exit 5 alone proves nothing (a stray file also exits 5): the layout check must name the migration.
  check(layout.status === 5 && layout.stdout.includes(`drizzle/${name}`), `6: the layout check should exit 5 naming drizzle/${name}, got ${layout.status}:\n${layout.stdout}`);
  ok(6, "a deleted migration makes the layout check exit 5, naming it");
  // the build itself refuses too: history is append-only, so the plan is not even made
  const again = build("v-after-delete", v3drop, "--allow-destructive");
  check(again.status === 5 && again.stdout.includes(`drizzle/${name}`), `6: a build over a deleted migration should exit 5 naming it, got ${again.status}:\n${again.stdout}\n${again.stderr}`);
  ok(6, "a build over a deleted migration exits 5 and writes nothing");
  writeFileSync(file, keep);
}

// ---- 7. renames across a unique, checks, a foreign key and a generated column
{
  const dir = join(out, "app2");
  const dataDir = join(out, "pgdata2");
  const author = (name, path, fields) => ({ name, path, fields, refs: [], operations: op, filters: [], counters: [] });
  const k1 = {
    resources: [
      author("Author", "authors", [{ name: "fullName", type: "string" }, { name: "handle", type: "string", unique: true }, { name: "age", type: "integer", min: 0, max: 150, optional: true }]),
      { ...author("Post", "posts", [{ name: "postTitle", type: "string" }, { name: "score", type: "integer", default: 0 }]), refs: [{ resource: "Author", field: "authorId", onDelete: "cascade" }], computed: [{ name: "double", type: "integer", formula: "score * 2" }] },
    ],
  };
  const k2 = {
    resources: [
      { ...author("Person", "people", [{ name: "fullName", type: "string" }, { name: "nick", type: "string", unique: true, renamedFrom: "handle" }, { name: "years", type: "integer", min: 0, max: 150, optional: true, renamedFrom: "age" }]), renamedFrom: "Author" },
      { ...author("Post", "posts", [{ name: "postTitle", type: "string" }, { name: "points", type: "integer", default: 0, renamedFrom: "score" }]), refs: [{ resource: "Person", field: "authorId", onDelete: "cascade" }], computed: [{ name: "double", type: "integer", formula: "points * 2" }] },
    ],
  };
  const env = { ...process.env, PGLITE_DATA_DIR: dataDir };
  const f1 = join(out, "k1.spec.json");
  const f2 = join(out, "k2.spec.json");
  writeFileSync(f1, JSON.stringify(k1));
  writeFileSync(f2, JSON.stringify(k2));
  const b1 = spawnSync(process.execPath, [buildCli, f1, dir], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, env });
  check(b1.status === 0, `7: v1 build exited ${b1.status}:\n${b1.stdout}\n${b1.stderr}`);
  const script = join(dir, "node_modules", ".accept-seed.mjs");
  writeFileSync(script, `import { PGlite } from "@electric-sql/pglite"; const c = new PGlite(process.argv[2]); const r = await c.query(process.argv[3]); await c.close(); console.log(JSON.stringify(r.rows));`);
  // seed through the database directly: the app's own migrations create the tables on its first start
  await (async () => {
    const child = spawn(process.execPath, ["src/server/main.ts"], { cwd: dir, env: { ...env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    while (!log.includes("listening")) await new Promise((r) => setTimeout(r, 100));
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
  })();
  const q = (query) => {
    const r = spawnSync(process.execPath, [script, dataDir, query], { cwd: dir, encoding: "utf8" });
    check(r.status === 0, `7: sql "${query}" failed: ${r.stderr}`);
    return JSON.parse(r.stdout.trim());
  };
  q("insert into authors (id, full_name, handle, age) values ('a1', 'Ada', 'ada', 36)");
  q("insert into posts (id, post_title, score, author_id) values ('p1', 'Engines', 21, 'a1')");
  const before = sqlFilesOf(dir);
  const b2 = spawnSync(process.execPath, [buildCli, f2, dir], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, env });
  check(b2.status === 0, `7: v2 build exited ${b2.status}:\n${b2.stdout}\n${b2.stderr}`);
  const added = sqlFilesOf(dir).filter((f) => !before.includes(f));
  check(added.length === 1 && /_rename\.sql$/.test(added[0]), `7: the renames should be the only new migration, got ${added.join(", ")}`);
  const text = readFileSync(join(dir, "drizzle", added[0]), "utf8");
  for (const want of ['RENAME TO "people"', 'RENAME COLUMN "handle" TO "nick"', 'RENAME COLUMN "age" TO "years"', 'RENAME COLUMN "score" TO "points"', "RENAME CONSTRAINT"])
    check(text.includes(want), `7: ${added[0]} lacks ${want}:\n${text}`);
  await (async () => {
    const child = spawn(process.execPath, ["src/server/main.ts"], { cwd: dir, env: { ...env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    const t = Date.now() + 120_000;
    while (!log.includes("listening")) {
      check(child.exitCode === null && Date.now() < t, `7: the migrated app did not start:\n${log}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
  })();
  const person = q("select nick, years, full_name from people")[0];
  const post = q("select points, double, author_id from posts")[0];
  check(person.nick === "ada" && person.years === 36 && person.full_name === "Ada", `7: the person row changed: ${JSON.stringify(person)}`);
  check(post.points === 21 && post.double === 42 && post.author_id === "a1", `7: the post row changed: ${JSON.stringify(post)}`);
  ok(7, `renamed Author -> Person, handle -> nick, age -> years, score -> points in one migration (${added[0]}); rows, the foreign key and the generated column intact`);
}

// ---- 8. the keys of an existing database are renames: tables, columns and the key column, rows kept
{
  const dir = join(out, "app3");
  const dataDir = join(out, "pgdata3");
  const mk = (extra) => ({
    resources: [
      { name: "Author", path: "authors", ...(extra ? { table: "tbl_authors", id: { type: "text", column: "author_pk" } } : {}), fields: [{ name: "fullName", type: "string" }, { name: "handle", type: "string", unique: true, ...(extra ? { column: "HANDLE" } : {}) }], refs: [], operations: op, filters: [], counters: [] },
      { name: "Post", path: "posts", ...(extra ? { table: "Posts" } : {}), fields: [{ name: "postTitle", type: "string", ...(extra ? { column: "ttl" } : {}) }], refs: [{ resource: "Author", field: "authorId", onDelete: "cascade", ...(extra ? { column: "author_ref" } : {}) }], operations: op, filters: [], counters: [] },
    ],
  });
  const env = { ...process.env, PGLITE_DATA_DIR: dataDir };
  const f1 = join(out, "s1.spec.json");
  const f2 = join(out, "s2.spec.json");
  writeFileSync(f1, JSON.stringify(mk(false)));
  writeFileSync(f2, JSON.stringify(mk(true)));
  const b1 = spawnSync(process.execPath, [buildCli, f1, dir], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, env });
  check(b1.status === 0, `8: v1 build exited ${b1.status}:\n${b1.stdout}\n${b1.stderr}`);
  const startApp = async () => {
    const port = await new Promise((resolve) => {
      const s = createServer().listen(0, () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    const child = spawn(process.execPath, ["src/server/main.ts"], { cwd: dir, env: { ...env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    const t = Date.now() + 120_000;
    while (!log.includes("listening")) {
      check(child.exitCode === null && Date.now() < t, `8: the app did not start:\n${log}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    return { port, stop: () => new Promise((r) => (child.exitCode !== null ? r() : (child.once("exit", r), child.kill("SIGTERM")))) };
  };
  const post = (port, path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let server = await startApp();
  const author = await (await post(server.port, "/authors", { fullName: "Ada", handle: "ada" })).json();
  const made = await post(server.port, "/posts", { postTitle: "Engines", authorId: author.id });
  check(made.status === 201, `8: seeding a post gave ${made.status}`);
  await server.stop();
  const before = sqlFilesOf(dir);
  const plan = spawnSync(process.execPath, [cli, "plan", dir, "--spec", f2], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, env });
  check(plan.status === 0, `8: plan exited ${plan.status}:\n${plan.stdout}`);
  for (const want of ["~ rename table authors -> tbl_authors", "~ rename table posts -> Posts", "~ rename column id -> author_pk of Author.id", "~ rename column handle -> HANDLE of Author.handle", "~ rename column post_title -> ttl of Post.postTitle", "~ rename column author_id -> author_ref of Post.authorId"])
    check(plan.stdout.includes(want), `8: the plan lacks "${want}":\n${plan.stdout}`);
  check(!/^[!?] /m.test(plan.stdout), `8: the plan holds a destructive line:\n${plan.stdout}`);
  const b2 = spawnSync(process.execPath, [buildCli, f2, dir], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, env });
  check(b2.status === 0, `8: the build with the keys exited ${b2.status}:\n${b2.stdout}\n${b2.stderr}`);
  const added = sqlFilesOf(dir).filter((f) => !before.includes(f));
  check(added.length === 1 && /_rename\.sql$/.test(added[0]), `8: the renames should be the only new migration, got ${added.join(", ")}`);
  const text = readFileSync(join(dir, "drizzle", added[0]), "utf8");
  for (const want of ['RENAME TO "tbl_authors"', 'RENAME TO "Posts"', 'RENAME COLUMN "id" TO "author_pk"', 'RENAME COLUMN "handle" TO "HANDLE"', 'RENAME COLUMN "author_id" TO "author_ref"'])
    check(text.includes(want), `8: ${added[0]} lacks ${want}:\n${text}`);
  server = await startApp();
  const got = await (await fetch(`http://127.0.0.1:${server.port}/authors/${author.id}`)).json();
  check(got.fullName === "Ada" && got.handle === "ada" && got.id === author.id, `8: the author changed: ${JSON.stringify(got)}`);
  const posts = await (await fetch(`http://127.0.0.1:${server.port}/authors/${author.id}/posts`)).json().catch(() => null);
  const listed = await (await fetch(`http://127.0.0.1:${server.port}/posts`)).json();
  check(Array.isArray(listed) && listed.length === 1 && listed[0].postTitle === "Engines" && listed[0].authorId === author.id, `8: the post changed: ${JSON.stringify(listed)} ${JSON.stringify(posts)}`);
  const dup = await post(server.port, "/authors", { fullName: "Twin", handle: "ada" });
  check(dup.status === 409, `8: the unique on the renamed column should still hold, got ${dup.status}`);
  const orphan = await post(server.port, "/posts", { postTitle: "x", authorId: "nobody" });
  check(orphan.status === 400, `8: the foreign key on the renamed column should still hold, got ${orphan.status}`);
  await server.stop();
  ok(8, `table, column and key-column keys on a built app are one rename migration (${added[0]}); the rows, the unique and the foreign key are intact`);
}

if (strict && pending.length) fail(`scenario ${pending.join(", ")} still needs the follow-up wiring (--strict)`);
console.log(`accept:migrate: ok — scenarios ${[...new Set(passed)].join(", ")} pass`);
