import { createRng } from "./rng";
import type { FieldType, ProjectSpec, Stamp, Style } from "./spec";

// ---------- 1. The model (the code equivalent of MapBuild) ----------
type Entity = ProjectSpec["entities"][number];
export type ProjectModel = ProjectSpec & { registry: string[] };

// ---------- 2. Design knobs as data tables (like biomeTuning) ----------
const STYLE_TUNING: Record<Style, { minEntities: number; maxEntities: number; refChance: number }> = {
  layered: { minEntities: 2, maxEntities: 4, refChance: 0.3 },
  featureFolders: { minEntities: 3, maxEntities: 6, refChance: 0.5 },
};
const NOUNS = ["User", "Order", "Invoice", "Product", "Ticket", "Shipment", "Review", "Team"] as const;
const FIELDS = ["title", "amount", "status", "notes", "priority", "active", "code"] as const;
const TYPES = ["string", "number", "boolean"] as const;

// ---------- 3a. Where parameters come from, option A: a seed (phases with named streams) ----------
export function specFromSeed(seed: number): ProjectSpec {
  const top = createRng(seed, "topology");
  const style = top.pick(["layered", "featureFolders"] as const);
  const stamp = top.pick(["pagination", "softDelete", "auditLog"] as const);
  const rng = createRng(seed, "domain");
  const tuning = STYLE_TUNING[style];
  const count = tuning.minEntities + rng.int(tuning.maxEntities - tuning.minEntities + 1);
  const names = rng.shuffle(NOUNS).slice(0, count);
  const entities = names.map((name, i) => ({
    name,
    fields: FIELDS.filter(() => rng.chance(0.45)).map((f) => ({ name: f, type: rng.pick(TYPES) as FieldType })),
    refs: names.slice(0, i).filter(() => rng.chance(tuning.refChance)), // a DAG by construction
  }));
  return { style, stamp, entities };
}
// Option B: an AI model fills a ProjectSpec against SPEC_JSON_SCHEMA (see spec.ts). Same pipeline below.

// ---------- 4. Repair the harmless gaps (like re-carving unreachable lanes) ----------
export function buildModel(spec: ProjectSpec): ProjectModel {
  const entities = spec.entities.map((e) => ({
    ...e,
    fields: e.fields.length ? e.fields : [{ name: "label", type: "string" as const }],
  }));
  return { ...spec, entities, registry: entities.map((e) => `${e.name}Service`) };
}

// ---------- 5. Measurable affordances (like computeMapAffordances) ----------
export function affordances(model: ProjectModel) {
  const depth = (name: string): number => {
    const e = model.entities.find((x) => x.name === name)!;
    return e.refs.length ? 1 + Math.max(...e.refs.map(depth)) : 0;
  };
  return {
    entities: model.entities.length,
    fields: model.entities.reduce((n, e) => n + e.fields.length, 0),
    maxRefDepth: Math.max(...model.entities.map((e) => depth(e.name))),
    allRegistered: model.entities.every((e) => model.registry.includes(`${e.name}Service`)),
  };
}

// ---------- 6. Render last: hand-written stamps, each with its own hand-written test ----------
const STAMPS: Record<Stamp, { code: string; test: string }> = {
  pagination: {
    code: `export type Page<T> = { items: T[]; total: number };
export function paginate<T>(items: T[], page: number, size: number): Page<T> {
  return { items: items.slice(page * size, page * size + size), total: items.length };
}
`,
    test: `assert.deepEqual(stamp.paginate([1, 2, 3, 4, 5], 1, 2), { items: [3, 4], total: 5 });`,
  },
  softDelete: {
    code: `export type SoftDeletable = { deletedAt?: number };
export function softDelete<T extends SoftDeletable>(item: T): T {
  return { ...item, deletedAt: Date.now() };
}
`,
    test: `assert.ok(typeof stamp.softDelete<stamp.SoftDeletable>({}).deletedAt === "number");`,
  },
  auditLog: {
    code: `export const auditLog: { at: number; action: string }[] = [];
export function audit(action: string): void {
  auditLog.push({ at: Date.now(), action });
}
`,
    test: `stamp.audit("created"); assert.equal(stamp.auditLog.at(-1)?.action, "created");`,
  },
};

const camel = (s: string) => `${s[0]!.toLowerCase()}${s.slice(1)}`;
const sample = (type: FieldType, name: string) =>
  type === "string" ? JSON.stringify(`${name}-1`) : type === "number" ? "1" : "true";

export function render(model: ProjectModel): Map<string, string> {
  const files = new Map<string, string>();
  const dir = (name: string) => (model.style === "layered" ? "services" : name.toLowerCase());
  files.set("shared/stamp.ts", STAMPS[model.stamp].code);
  for (const e of model.entities) {
    const lines = [
      ...e.refs.map((r) => `import type { ${r} } from "../${dir(r)}/${r}";`),
      `export interface ${e.name} {`,
      `  id: string;`,
      ...e.fields.map((f) => `  ${f.name}: ${f.type};`),
      ...e.refs.map((r) => `  ${camel(r)}Id: ${r}["id"];`),
      `}`,
      `export class ${e.name}Service {`,
      `  private rows = new Map<string, ${e.name}>();`,
      `  create(row: ${e.name}): ${e.name} { this.rows.set(row.id, row); return row; }`,
      `  get(id: string): ${e.name} | undefined { return this.rows.get(id); }`,
      `  list(): ${e.name}[] { return [...this.rows.values()]; }`,
      `}`,
    ];
    files.set(`${dir(e.name)}/${e.name}.ts`, `${lines.join("\n")}\n`);
  }
  const imports = model.entities.map((e) => `import { ${e.name}Service } from "./${dir(e.name)}/${e.name}";`);
  files.set(
    "app.ts",
    `${imports.join("\n")}\nexport * from "./shared/stamp";\nexport const container = {\n${model.registry
      .map((s) => `  ${camel(s)}: new ${s}(),`)
      .join("\n")}\n};\n`,
  );

  // The tests come from the SAME model as the code, so they always match it.
  const tests = model.entities.map((e) => {
    const svc = `container.${camel(e.name)}Service`;
    const row = [
      `id: "${camel(e.name)}-1"`,
      ...e.fields.map((f) => `${f.name}: ${sample(f.type, f.name)}`),
      ...e.refs.map((r) => `${camel(r)}Id: "${camel(r)}-1"`),
    ].join(", ");
    return [
      `{ // ${e.name}: create, get, list`,
      `  const row = { ${row} };`,
      `  ${svc}.create(row);`,
      `  assert.deepEqual(${svc}.get(row.id), row);`,
      `  assert.equal(${svc}.list().length, 1);`,
      `  assert.equal(${svc}.get("missing"), undefined);`,
      `}`,
    ].join("\n");
  });
  files.set(
    "app.test.ts",
    `import assert from "node:assert/strict";\nimport { container } from "./app";\nimport * as stamp from "./shared/stamp";\n\n${tests.join("\n")}\n${STAMPS[model.stamp].test}\n`,
  );
  return files;
}
