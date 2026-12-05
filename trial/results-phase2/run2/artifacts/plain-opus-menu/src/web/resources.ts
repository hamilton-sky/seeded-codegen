export type FieldKind = "text" | "enum" | "number" | "ref" | "bool";

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  /** Shown on forms (set by the user). */
  input?: boolean;
  options?: string[];
  /** For refs: the resource path referred to. */
  ref?: string;
  label?: string;
  /** For numbers: limits for the client check. */
  min?: number;
  max?: number;
  decimals?: number;
}

export interface FilterSpec {
  /** testid suffix */
  field: string;
  kind: "text" | "bool" | "range";
  /** query param(s) */
  param?: string;
  min?: string;
  max?: string;
  label?: string;
}

export interface ResourceSpec {
  path: string;
  title: string;
  singular: string;
  blurb: string;
  fields: FieldSpec[];
  filters: FilterSpec[];
  search: boolean;
}

export const resources: ResourceSpec[] = [
  {
    path: "ingredients",
    title: "Ingredients",
    singular: "ingredient",
    blurb: "What we buy, and what one unit costs us this week.",
    fields: [
      { name: "name", kind: "text", input: true },
      { name: "unit", kind: "enum", input: true, options: ["kg", "l", "each"] },
      { name: "costPerUnit", kind: "number", input: true, min: 0, max: 1000, decimals: 2 },
    ],
    filters: [{ field: "unit", kind: "text", param: "unit" }],
    search: true,
  },
  {
    path: "dishes",
    title: "Dishes",
    singular: "dish",
    blurb: "What each dish costs us and what we keep. Our floor is a 65% margin.",
    fields: [
      { name: "name", kind: "text", input: true },
      { name: "section", kind: "enum", input: true, options: ["starter", "main", "dessert", "drink"] },
      { name: "price", kind: "number", input: true, min: 0, max: 500, decimals: 2 },
      { name: "cost", kind: "number" },
      { name: "margin", kind: "number" },
      { name: "lowMargin", kind: "bool" },
      { name: "lineCount", kind: "number" },
      { name: "status", kind: "enum", options: ["draft", "on-menu", "retired"] },
    ],
    filters: [
      { field: "section", kind: "text", param: "section" },
      { field: "status", kind: "text", param: "status" },
      { field: "lowMargin", kind: "bool", param: "lowMargin" },
      { field: "price", kind: "range", min: "price.gte", max: "price.lte" },
      { field: "margin", kind: "range", min: "margin.gte", max: "margin.lt" },
    ],
    search: true,
  },
  {
    path: "dish-lines",
    title: "Dish lines",
    singular: "dish line",
    blurb: "Every recipe line: an ingredient and how much of it goes in.",
    fields: [
      { name: "dishId", kind: "ref", input: true, ref: "dishes", label: "Dish" },
      { name: "ingredientId", kind: "ref", input: true, ref: "ingredients", label: "Ingredient" },
      { name: "quantity", kind: "number", input: true, min: 0, max: 100, decimals: 3 },
      { name: "lineCost", kind: "number" },
    ],
    filters: [{ field: "ingredientId", kind: "text", param: "ingredientId", label: "Ingredient" }],
    search: false,
  },
];

export function resourceOf(path: string): ResourceSpec | undefined {
  return resources.find((r) => r.path === path);
}

export function filterParams(spec: ResourceSpec): string[] {
  const out: string[] = spec.search ? ["q"] : [];
  for (const f of spec.filters) {
    if (f.kind === "range") out.push(f.min!, f.max!);
    else out.push(f.param!);
  }
  return out;
}
