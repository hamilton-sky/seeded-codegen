// The parameters an AI model fills in. The model never writes code; it only produces this object.

export type FieldType = "string" | "number" | "boolean";
export type Style = "layered" | "featureFolders";
export type Stamp = "pagination" | "softDelete" | "auditLog";

export type ProjectSpec = {
  style: Style;
  stamp: Stamp;
  entities: { name: string; fields: { name: string; type: FieldType }[]; refs: string[] }[];
};

/** JSON Schema to hand the model as a structured-output / tool input schema. */
export const SPEC_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["style", "stamp", "entities"],
  properties: {
    style: { enum: ["layered", "featureFolders"] },
    stamp: { enum: ["pagination", "softDelete", "auditLog"] },
    entities: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "fields", "refs"],
        properties: {
          name: { type: "string", pattern: "^[A-Z][A-Za-z0-9]*$" },
          fields: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "type"],
              properties: {
                name: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
                type: { enum: ["string", "number", "boolean"] },
              },
            },
          },
          refs: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

/**
 * Checks the schema cannot express. Errors are written for the model to read and fix,
 * so the loop is: model fills spec -> validate -> errors back to the model -> retry.
 */
export function validateSpec(spec: ProjectSpec): string[] {
  const errors: string[] = [];
  const names = spec.entities.map((e) => e.name);
  const seen = new Set<string>();
  for (const name of names) {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) errors.push(`Entity "${name}" must be PascalCase.`);
    if (seen.has(name)) errors.push(`Entity "${name}" is declared twice.`);
    seen.add(name);
  }
  for (const e of spec.entities) {
    const fieldNames = new Set<string>();
    for (const f of e.fields) {
      if (!/^[a-z][A-Za-z0-9]*$/.test(f.name)) errors.push(`${e.name}.${f.name} must be camelCase.`);
      if (f.name === "id") errors.push(`${e.name}.id is generated; remove it from fields.`);
      if (fieldNames.has(f.name)) errors.push(`${e.name}.${f.name} is declared twice.`);
      fieldNames.add(f.name);
    }
    for (const r of e.refs) {
      if (!seen.has(r)) errors.push(`${e.name} refers to unknown entity "${r}". Known: ${names.join(", ")}.`);
      if (r === e.name) errors.push(`${e.name} cannot refer to itself.`);
      if (fieldNames.has(`${r[0]!.toLowerCase()}${r.slice(1)}Id`))
        errors.push(`${e.name} has a field that clashes with the generated ref field for ${r}.`);
    }
  }
  // Refs must form a DAG so imports never cycle.
  const byName = new Map(spec.entities.map((e) => [e.name, e]));
  const state = new Map<string, "visiting" | "done">();
  const visit = (name: string, path: string[]): void => {
    if (state.get(name) === "done") return;
    if (state.get(name) === "visiting") {
      errors.push(`Reference cycle: ${[...path, name].join(" -> ")}.`);
      return;
    }
    state.set(name, "visiting");
    for (const r of byName.get(name)?.refs ?? []) if (byName.has(r)) visit(r, [...path, name]);
    state.set(name, "done");
  };
  for (const name of names) visit(name, []);
  return errors;
}
