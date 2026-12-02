import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { PACKAGE_TAKEN } from "./names";
import { renderPythonBackend } from "./render";
import { renderSqlAlchemy, renderTablesIndex } from "./render-sqlalchemy";

const kitchen = (): ApiModel => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "src", "fixtures", "python-kitchen.spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  return buildApiModel(spec);
};

function table(name: string): string {
  const m = kitchen();
  const r = m.resources.find((x) => x.name === name);
  assert.ok(r);
  return renderSqlAlchemy(r, m);
}

test("one Core Table per resource on the shared MetaData: id (text primary key, a uuid4) and created_at first", () => {
  const text = table("HeadCoach");
  assert.match(text, /^head_coaches = _sa\.Table\($/m, "the variable and the table are the path with _ for -");
  assert.ok(text.includes(`    "head_coaches",\n    _metadata,\n`));
  assert.ok(text.includes(`_sa.Column("id", _sa.Text(), primary_key=True, default=_new_id)`));
  assert.ok(text.includes(`_sa.Column("created_at", _sa.DateTime(), nullable=False, default=_now)`));
  const columns = [...text.matchAll(/_sa\.Column\("([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(columns, ["id", "created_at", "name", "team_id"], "then each field and ref in snake case");
});

test("columns hold NOT NULL, defaults and unique as the drizzle schema does", () => {
  const players = table("Player");
  assert.ok(players.includes(`_sa.Column("name", _sa.Text(), nullable=False)`));
  assert.ok(players.includes(`_sa.Column("nickname", _sa.Text(), nullable=True)`));
  assert.ok(players.includes(`_sa.Column("email", _sa.Text(), nullable=False, unique=True)`));
  assert.ok(players.includes(`_sa.Column("position", _sa.Text(), nullable=False, server_default="forward")`));
  assert.ok(players.includes(`_sa.Column("rating", _sa.Float(), nullable=False, server_default=_sa.text("5"))`));
  assert.ok(players.includes(`_sa.Column("active", _sa.Boolean(), nullable=False, server_default=_sa.text("1"))`));
  assert.ok(players.includes(`_sa.Column("age", _sa.Integer(), nullable=False)`));
});

test("refs are NOT NULL foreign keys with their ON DELETE", () => {
  assert.ok(table("Player").includes(`_sa.Column("team_id", _sa.Text(), _sa.ForeignKey("teams.id", ondelete="CASCADE"), nullable=False)`));
  assert.ok(table("HeadCoach").includes(`_sa.Column("team_id", _sa.Text(), _sa.ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False)`));
});

test("min/max are CHECKs named <table>_<column>_min|max, as render-drizzle names them", () => {
  const players = table("Player");
  assert.ok(players.includes(`_sa.CheckConstraint("\\"age\\" >= 10", name="players_age_min")`));
  assert.ok(players.includes(`_sa.CheckConstraint("\\"age\\" <= 99", name="players_age_max")`));
  assert.ok(players.includes(`_sa.CheckConstraint("\\"rating\\" <= 10", name="players_rating_max")`));
  assert.ok(!players.includes("goals_min"), "a field without bounds has no CHECK");
  assert.ok(table("Team").includes(`name="teams_budget_min"`));
});

test("a keyword column name stays the column; the MetaData names every constraint", () => {
  assert.ok(table("Class").includes(`_sa.Column("from", _sa.Text(), nullable=False)`));
  assert.ok(table("Class").includes(`_sa.Column("import", _sa.Integer(), nullable=True)`));
  const index = renderTablesIndex(kitchen());
  assert.ok(index.includes("metadata = sa.MetaData("));
  for (const key of ['"uq":', '"fk":', '"pk":', '"ix":']) assert.ok(index.includes(key), key);
  assert.ok(index.includes("def new_id() -> str:"));
  assert.ok(index.includes("uuid.uuid4()"));
  assert.ok(index.includes("def now() -> datetime:"));
});

test("a field named createdAt is refused, naming it", () => {
  const spec: ApiSpec = { resources: [{ name: "Thing", path: "things", fields: [{ name: "createdAt", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] }] };
  const m = buildApiModel(spec);
  assert.throws(() => renderSqlAlchemy(m.resources[0]!, m), /Thing\.createdAt is generated/);
});

test("every name server/tables/__init__.py binds is one a resource's module cannot take", () => {
  const index = renderTablesIndex(kitchen());
  const bound = [
    ...[...index.matchAll(/^import ([A-Za-z_][A-Za-z0-9_]*)(?: as ([A-Za-z_][A-Za-z0-9_]*))?$/gm)].map((m) => m[2] ?? m[1]!),
    ...[...index.matchAll(/^from [A-Za-z_.]+ import (.+)$/gm)].flatMap((m) => m[1]!.split(",").map((n) => n.trim().split(" as ").pop()!)),
    ...[...index.matchAll(/^([A-Za-z_][A-Za-z0-9_]*) = /gm)].map((m) => m[1]!),
    ...[...index.matchAll(/^def ([A-Za-z_][A-Za-z0-9_]*)\(/gm)].map((m) => m[1]!),
  ];
  assert.deepEqual([...bound].sort(), ["UTC", "datetime", "metadata", "new_id", "now", "sa", "uuid"]);
  for (const name of bound) assert.ok(PACKAGE_TAKEN.has(name), `${name} is taken`);
});

test("resources named Metadata, Now, NewId, Uuid, Datetime and Sa get modules that leave the package's names alone", () => {
  const spec = {
    resources: ["Metadata", "Now", "NewId", "Uuid", "Datetime", "Sa"].map((name) => ({
      name, path: name.toLowerCase(), fields: [{ name: "title", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [],
    })),
  } as unknown as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  const files = renderPythonBackend(buildApiModel(spec));
  for (const m of ["metadata_", "now_", "new_id_", "uuid_", "datetime_", "sa_"]) assert.ok(files.has(`server/tables/${m}.py`), m);
  for (const m of ["metadata", "now", "new_id", "uuid", "datetime", "sa"]) assert.ok(!files.has(`server/tables/${m}.py`), m);
});

// ── Business rules: the columns the server sets ─────────────────────────────────────────────────────────

const rules = (): ApiModel => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "src", "fixtures", "python-rules.spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  return buildApiModel(spec);
};

test("server-set columns come after the client ones, as the drizzle schema has them, with their defaults and CHECKs", () => {
  const m = rules();
  const text = renderSqlAlchemy(m.resources.find((x) => x.name === "Board")!, m);
  assert.deepEqual([...text.matchAll(/_sa\.Column\("([a-z_]+)"/g)].map((x) => x[1]), ["id", "created_at", "name", "budget", "status", "score", "weight"]);
  assert.ok(text.includes(`_sa.Column("status", _sa.Text(), nullable=False, server_default="draft")`));
  assert.ok(text.includes(`_sa.Column("score", _sa.Integer(), nullable=False, server_default=_sa.text("0"))`));
  assert.ok(text.includes(`_sa.CheckConstraint("\\"score\\" >= 0", name="boards_score_min")`), "a readOnly field's bounds are held by the database too");
});

test("a computed field is a stored generated column over the row's columns, as Postgres stores it for the TypeScript app", () => {
  const m = rules();
  const board = renderSqlAlchemy(m.resources.find((x) => x.name === "Board")!, m);
  assert.ok(board.includes(`_sa.Column("weight", _sa.Float(), _sa.Computed("((\\"budget\\" * 2) + 1)", persisted=True), nullable=True)`), board);
  const card = renderSqlAlchemy(m.resources.find((x) => x.name === "Card")!, m);
  assert.ok(card.includes(`_sa.Column("double", _sa.Integer(), _sa.Computed("(\\"points\\" * 2)", persisted=True), nullable=True)`), card);
});

const computedFixture = (): ApiModel => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "src", "fixtures", "python-computed.spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  return buildApiModel(spec);
};

test("a computed field's CHECK refuses the rows Postgres cannot work it out for: division by zero, a value outside its type", () => {
  const m = computedFixture();
  const text = renderSqlAlchemy(m.resources[0]!, m);
  const checks = [...text.matchAll(/_sa\.CheckConstraint\((.*), name="([a-z_]+)"\)/g)].map((x) => [JSON.parse(x[1]!) as string, x[2]]);
  const FLOAT = "BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308";
  assert.deepEqual(checks, [
    [`("b" <> 0 OR "a" IS NULL) AND (("a" / "b") ${FLOAT}) AND (NOT (("a" / "b") = 0 AND "a" <> 0))`, "ratios_q_computed"],
    [`(("n" * "n") BETWEEN -2147483648 AND 2147483647)`, "ratios_big_computed"],
    [`(("a" * 2) ${FLOAT}) AND (NOT (("a" * 2) = 0 AND "a" <> 0)) AND ((("a" * 2) + 1) ${FLOAT})`, "ratios_twice_computed"],
  ]);
});

test("the table module lists the computed CHECKs before the min/max ones, the order its CREATE TABLE has them in (server/schema.py writes that DDL; trial/accept-regen.mjs checks the database)", () => {
  const m = rules();
  const card = renderSqlAlchemy(m.resources.find((x) => x.name === "Card")!, m);
  const names = [...card.matchAll(/_sa\.CheckConstraint\(.*, name="([a-z_]+)"\)/g)].map((x) => x[1]);
  assert.deepEqual(names, ["cards_double_computed", "cards_points_min"]);
  assert.ok(card.includes(`_sa.CheckConstraint("((\\"points\\" * 2) BETWEEN -2147483648 AND 2147483647)", name="cards_double_computed")`), card);
});

test("a CHECK names each term once: b * b gives one b <> 0", () => {
  const spec = {
    resources: [
      {
        name: "Calc",
        path: "calcs",
        fields: [
          { name: "a", type: "number", default: 1 },
          { name: "b", type: "number", default: 1 },
        ],
        refs: [],
        operations: ["create", "get"],
        filters: [],
        counters: [],
        computed: [{ name: "inner", type: "number", formula: "a / (b * b)" }],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  const m = buildApiModel(spec);
  const text = renderSqlAlchemy(m.resources[0]!, m);
  const check = JSON.parse(/_sa\.CheckConstraint\((.*), name="calcs_inner_computed"\)/.exec(text)![1]!) as string;
  assert.ok(check.includes(`(NOT (("b" * "b") = 0 AND "b" <> 0))`), check);
  assert.ok(!check.includes(`"b" <> 0 AND "b" <> 0`), check);
});
