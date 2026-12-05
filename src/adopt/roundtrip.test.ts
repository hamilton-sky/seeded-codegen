// The strongest check: an app we generated is adopted back. For every shipped target the database its generator
// produced (the real drizzle-kit output, src/adopt/fixtures/drizzle/<target>.sql, run in PGlite and, translated, in
// SQLite) and the OpenAPI document renderOpenApi writes are adopted, and the result is compared with the spec the app
// was generated from. Not everything a spec says is in a database or an OpenAPI document; LOSSY_* below is the whole
// list of what does not come back, and docs/adopt.md carries the same list. A key not listed there must round-trip.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { introspectPostgres } from "./db/postgres";
import { introspectSqliteDb } from "./db/sqlite";
import { adoptNorm, printFormula } from "./emit";
import { parseFormula } from "../http/business";
import { adoptOpenApi } from "./openapi";
import { openTestPg } from "./pglite-testkit";
import { renderOpenApi } from "./render-openapi";
import { buildApiModel } from "../model/api-model";
import { renderBackend } from "../backend/render";
import { type ApiSpec, type Field, type Resource, validateHouseSpec } from "../http/spec";
import { HOUSE_SPEC_JSON_SCHEMA } from "../http/spec";
import Ajv from "ajv";

const repo = join(__dirname, "..", "..");
const FIXTURES = join(repo, "src", "adopt", "fixtures");

/** What an adopted database cannot return, and why. */
export const LOSSY_DB: Record<string, string> = {
  "Field.format (email, date)": "a text column; the format lives in the app's validation",
  "Field.values": "the generated schema has no CHECK for the values; the app enforces them",
  "Field.immutable, Field.readOnly": "app behaviour; the column is an ordinary column",
  "Resource.operations, filters, sort, paginate, counters": "routes, not tables (adopt defaults to all five operations and no filters)",
  "Ref.nestedList, Ref.whileParent": "routes and rules, not columns",
  "Resource.hooks, actions, stateMachine, aggregates, permissions, owner": "handlers and rules; the owner column comes back as a plain field",
  "Resource.computed (SQLite only)": "SQLite does not keep the generated expression; Postgres does and the formula comes back",
  "auth, jobs, webhooks, checks, ui": "not in the database (the webhook outbox table is recognised and left out)",
};
/** What an adopted OpenAPI document cannot return. */
export const LOSSY_OPENAPI: Record<string, string> = {
  "Ref.whileParent": "a rule, not an operation",
  "Transition.guards, Transition.effect, StateMachine.editable": "business rules; the document only names the route",
  "Resource.hooks, aggregates, permissions, owner": "handlers and rules; the owner field comes back as an optional field",
  "auth.roles, jobs, webhooks, checks, ui": "the document names the API-key header, not the roles",
  "Resource.sort.caseInsensitive when no x-default-sort": "only our own x- hint carries it",
  "Field.type money, percent, tags, text, url, phone, datetime, file, image": "only our own x-kind hint (with x-currency, x-min-items, x-max-items, x-accept, x-max-bytes) names them; a third-party document reads as strings and numbers",
  "Resource.filters other than exact, search, sortable, links, title, layout": "query parameters that are not a field's own name (ranges, any-of, contains, ?q=, ?sort=) are reported, not adopted",
  "Resource.unique, noOverlap, capacity, monotonic, number, archive, csv, compare": "business rules and routes; a record number's field comes back optional",
  "Field.readOnly with no default": "the document marks it readOnly exactly as it marks a server-set field, so it comes back an ordinary optional field",
};

// ---------- the specs ----------

function shipped(): { label: string; spec: ApiSpec }[] {
  const dirs = ["examples/http", "examples/business", "src/fixtures"];
  const files = [
    ...readdirSync(join(repo, "targets"), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(repo, "targets", d.name, "spec.json"))).map((d) => `targets/${d.name}/spec.json`),
    ...dirs.flatMap((d) => readdirSync(join(repo, d)).filter((f) => f.endsWith(".spec.json")).map((f) => `${d}/${f}`)),
  ].sort();
  const out: { label: string; spec: ApiSpec }[] = [];
  for (const f of files) {
    const spec = JSON.parse(readFileSync(join(repo, f), "utf8")) as ApiSpec;
    if (validateHouseSpec(spec).length === 0) out.push({ label: f, spec });
  }
  return out;
}
const SPECS = shipped();
const numbersOf = (spec: ApiSpec): Map<string, string> => new Map(spec.resources.flatMap((r) => (r.number ? [[r.path, r.number.field] as [string, string]] : [])));
const ownersOf = (spec: ApiSpec): Map<string, string> => new Map(spec.resources.flatMap((r) => (r.owner ? [[r.path, r.owner] as [string, string]] : [])));

// ---------- projections: only what the source can carry ----------

type P = Record<string, unknown>;
const compact = <T extends P>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const norm = (s: string): string => {
  const f = parseFormula(s);
  return typeof f === "string" ? s : printFormula(f);
};
const byName = <T extends { name: string }>(xs: T[]): T[] => [...xs].sort((a, b) => a.name.localeCompare(b.name));

/** A whole number's strict bound is the next whole number's inclusive one: adopt reads it that way, so both sides do. */
const bounds = (f: Field): P => {
  const whole = f.type === "integer";
  const min = whole && f.exclusiveMin !== undefined && Number.isInteger(f.exclusiveMin) ? Math.max(f.min ?? -Infinity, f.exclusiveMin + 1) : f.min;
  const max = whole && f.exclusiveMax !== undefined && Number.isInteger(f.exclusiveMax) ? Math.min(f.max ?? Infinity, f.exclusiveMax - 1) : f.max;
  const strict = (v: number | undefined, side: "exclusiveMin" | "exclusiveMax"): number | undefined => (whole && Number.isInteger(v) ? undefined : v);
  return { min, max, exclusiveMin: strict(f.exclusiveMin, "exclusiveMin"), exclusiveMax: strict(f.exclusiveMax, "exclusiveMax") };
};
const fieldDb = (f: Field): P => compact({ name: f.name, type: f.type, optional: f.optional, default: f.default, unique: f.unique, ...bounds(f), minLength: f.minLength, maxLength: f.maxLength });
const fieldApi = (f: Field): P => compact({ ...fieldDb(f), format: f.format, values: f.values, immutable: f.immutable, readOnly: f.readOnly && f.default !== undefined ? true : undefined, currency: f.currency, minItems: f.minItems, maxItems: f.maxItems, accept: f.accept, maxBytes: f.maxBytes, label: f.label });

/** `owners`: path -> the original's owner field, which comes back as a plain field (or, named after a resource, a guessed reference) and is left out of both sides. */
function project(spec: ApiSpec, kind: "db" | "openapi", dbKind?: "pg" | "sqlite", owners: Map<string, string> = new Map(), numbers: Map<string, string> = new Map()): P[] {
  return [...spec.resources]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((r: Resource) => {
      const numbered = numbers.get(r.path);
      // A record number is worked out by the server, so the document names it read-only and it comes back optional.
      const fields = r.fields.filter((f) => f.name !== owners.get(r.path)).map((f) => (kind === "db" ? fieldDb : fieldApi)(f.name === numbered ? { ...f, optional: undefined } : f));
      const base: P = {
        name: r.name,
        path: r.path,
        fields: [...fields].sort((a, b) => String(a.name).localeCompare(String(b.name))),
        refs: [...r.refs].filter((x) => x.field !== owners.get(r.path)).map((x) => compact({ resource: x.resource, field: x.field, onDelete: x.onDelete, nestedList: kind === "openapi" ? x.nestedList === true : undefined })).sort((a, b) => String(a.field).localeCompare(String(b.field))),
      };
      if (kind === "db" && dbKind === "sqlite") return base;
      base.computed = byName(r.computed ?? []).map((c) => compact({ name: c.name, type: c.type, formula: norm(c.formula), currency: c.currency }));
      if (kind === "openapi") {
        Object.assign(base, {
          operations: [...r.operations].sort(),
          filters: r.filters.filter((f) => typeof f === "string" || (f.match ?? "exact") === "exact").map((f) => (typeof f === "string" ? f : f.field)).filter((n) => r.fields.some((x) => x.name === n) || r.refs.some((x) => x.field === n)).sort(),
          sort: r.sort ? { field: r.sort.field, caseInsensitive: r.sort.caseInsensitive === true } : null,
          paginate: r.paginate ?? null,
          counters: [...r.counters].map((c) => compact({ ...c })).sort((a, b) => a.action.localeCompare(b.action)),
          actions: [...(r.actions ?? [])].map((a) => compact({ name: a.name, label: a.label })).sort((a, b) => String(a.name).localeCompare(String(b.name))),
          transitions: r.stateMachine ? byName(r.stateMachine.transitions.map((t) => compact({ name: t.name, from: t.from, to: t.to, label: t.label }))) : [],
        });
      }
      return base;
    });
}

// ---------- the databases ----------

const DRIZZLE = join(FIXTURES, "drizzle");
const dbTargets = readdirSync(DRIZZLE).filter((f) => f.endsWith(".sql")).map((f) => f.replace(/\.sql$/, "")).sort();

function ddl(target: string): string {
  return readFileSync(join(DRIZZLE, `${target}.sql`), "utf8");
}

/** drizzle-kit's Postgres DDL as SQLite takes it: foreign keys inline, no qualified names, text timestamps. */
export function toSqlite(pg: string): string {
  const alters = [...pg.matchAll(/ALTER TABLE "(\w+)" ADD CONSTRAINT ("[\w]+") (FOREIGN KEY \([^)]*\) REFERENCES "public"\.("\w+")\(("\w+")\) ON DELETE (\w+(?: \w+)?) ON UPDATE (?:no action|restrict|cascade));?/g)];
  let out = pg.replace(/ALTER TABLE[^;]*;/g, "").replace(/--> statement-breakpoint\n?/g, "");
  for (const a of alters) {
    const [, table, name, fk] = a;
    const re = new RegExp(`(CREATE TABLE "${table}" \\([\\s\\S]*?)\\n\\);`);
    out = out.replace(re, (_m, head: string) => `${head},\n\tCONSTRAINT ${name} ${fk!.replace('"public".', "")}\n);`);
  }
  return out
    .replace(/timestamp with time zone DEFAULT now\(\)/g, "text DEFAULT CURRENT_TIMESTAMP")
    .replace(/timestamp with time zone/g, "text")
    .replace(/"\w+"\."(\w+)"/g, '"$1"');
}

test("the drizzle-kit fixtures are for the specs the targets have today", () => {
  for (const t of dbTargets) {
    const text = ddl(t);
    const sha = /spec-sha256: ([0-9a-f]{64})/.exec(text)?.[1];
    const now = createHash("sha256").update(readFileSync(join(repo, "targets", t, "spec.json"))).digest("hex");
    assert.equal(sha, now, `targets/${t}/spec.json changed: regenerate src/adopt/fixtures/drizzle/${t}.sql (see its README)`);
  }
  assert.ok(dbTargets.length >= 8, `${dbTargets}`);
});

for (const t of dbTargets) {
  const original = (JSON.parse(readFileSync(join(repo, "targets", t, "spec.json"), "utf8")) as ApiSpec);

  test(`round trip, Postgres: targets/${t}`, async () => {
    const db = openTestPg();
    try {
      await db.exec(ddl(t));
      const r = adoptNorm(await introspectPostgres((sql, params) => db.query(sql, params)));
      assert.deepEqual(r.errors, []);
      assert.deepEqual(validateHouseSpec(r.spec), []);
      assert.deepEqual(project(r.spec, "db", "pg", ownersOf(original)), project(original, "db", "pg", ownersOf(original)));
      // The proxy for "zero migration": the generator's own drizzle schema from the adopted spec holds the same table
      // and column lines as the one from the original (column order aside), so drizzle-kit would see no change.
      const schemaLines = (spec: ApiSpec): string[] => {
        const files = renderBackend(buildApiModel(spec));
        return [...files].filter(([p]) => /^src\/db\/.+-schema\.ts$/.test(p) && !p.endsWith("/schema.ts") && !p.includes("webhook-outbox")).flatMap(([p, text]) => text.split("\n").filter((l) => l.trim() && !l.startsWith("//")).map((l) => `${p}: ${l.trim()}`)).sort();
      };
      assert.ok(schemaLines(original).length > 10);
      assert.deepEqual(schemaLines(r.spec), schemaLines(original));
      // Nothing was held back or refused: a generated database has none of what needs Phase 1 or a person.
      assert.deepEqual(r.report.filter((e) => e.level === "refused" || e.level === "pending").map((e) => `${e.where}: ${e.message}`), []);
    } finally {
      await db.close();
    }
  });

  test(`round trip, SQLite: targets/${t}`, () => {
    const db = new DatabaseSync(":memory:");
    db.exec(toSqlite(ddl(t)));
    const r = adoptNorm(introspectSqliteDb(db));
    assert.deepEqual(r.errors, []);
    assert.deepEqual(validateHouseSpec(r.spec), []);
    assert.deepEqual(project(r.spec, "db", "sqlite", ownersOf(original)), project(original, "db", "sqlite", ownersOf(original)));
    const unread = r.report.filter((e) => e.level === "unmapped" && /Generated column/.test(e.message)).length;
    assert.equal(unread, (original.resources.flatMap((x) => x.computed ?? [])).length, "each computed field is a reported generated column");
  });
}

// ---------- OpenAPI ----------

test("there are specs to round-trip", () => {
  assert.ok(SPECS.length >= 20, `${SPECS.length}`);
});

for (const { label, spec } of SPECS) {
  test(`round trip, OpenAPI: ${label}`, async () => {
    const doc = renderOpenApi(buildApiModel(spec));
    const r = await adoptOpenApi(doc as Record<string, unknown>, `renderOpenApi(${label})`);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(validateHouseSpec(r.spec), []);
    assert.deepEqual(project(r.spec, "openapi", undefined, ownersOf(spec), numbersOf(spec)), project(spec, "openapi", undefined, ownersOf(spec), numbersOf(spec)));
    assert.equal(r.spec.auth !== undefined, spec.auth !== undefined);
    assert.deepEqual(r.report.filter((e) => e.level === "refused").map((e) => e.message), []);
  });
}

test("adopted specs also pass the house JSON Schema", async () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(HOUSE_SPEC_JSON_SCHEMA);
  for (const { label, spec } of SPECS.slice(0, 40)) {
    const r = await adoptOpenApi(renderOpenApi(buildApiModel(spec)) as Record<string, unknown>);
    // `auth` has a schema entry for roles/custom only; adopt writes exactly those.
    assert.ok(validate(JSON.parse(JSON.stringify(r.spec))), `${label}: ${ajv.errorsText(validate.errors)}`);
  }
});
