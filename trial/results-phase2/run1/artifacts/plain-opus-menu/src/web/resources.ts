export type RefPath = "ingredients" | "dishes";

export type FieldDef = {
  name: string;
  kind: "text" | "number" | "enum" | "ref" | "bool";
  options?: string[];
  ref?: RefPath;
  /** Shown in the form (server-set fields are not). */
  form?: boolean;
  /** For numbers: upper bound and allowed decimals. */
  max?: number;
  places?: number;
};

export type FilterDef =
  | { kind: "enum"; field: string; options: string[] }
  | { kind: "bool"; field: string }
  | { kind: "text"; field: string }
  | { kind: "range"; field: string; minParam: string; maxParam: string };

export type ResourceDef = {
  path: "ingredients" | "dishes" | "dish-lines";
  title: string;
  singular: string;
  fields: FieldDef[];
  filters: FilterDef[];
  search: boolean;
  display: (row: Record<string, unknown>) => string;
  blurb: string;
};

export const UNITS = ["kg", "l", "each"];
export const SECTIONS = ["starter", "main", "dessert", "drink"];
export const STATUSES = ["draft", "on-menu", "retired"];

export const ingredients: ResourceDef = {
  path: "ingredients",
  title: "Ingredients",
  singular: "ingredient",
  blurb: "What we buy, the unit we buy it in and what one unit costs us.",
  fields: [
    { name: "name", kind: "text", form: true },
    { name: "unit", kind: "enum", options: UNITS, form: true },
    { name: "costPerUnit", kind: "number", form: true, max: 1000, places: 2 },
  ],
  filters: [{ kind: "enum", field: "unit", options: UNITS }],
  search: true,
  display: (r) => String(r.name ?? ""),
};

export const dishes: ResourceDef = {
  path: "dishes",
  title: "Dishes",
  singular: "dish",
  blurb: "Every dish, what it costs us and what we keep. Our margin floor is 65%.",
  fields: [
    { name: "name", kind: "text", form: true },
    { name: "section", kind: "enum", options: SECTIONS, form: true },
    { name: "price", kind: "number", form: true, max: 500, places: 2 },
    { name: "cost", kind: "number" },
    { name: "margin", kind: "number" },
    { name: "lowMargin", kind: "bool" },
    { name: "lineCount", kind: "number" },
    { name: "status", kind: "enum", options: STATUSES },
  ],
  filters: [
    { kind: "enum", field: "section", options: SECTIONS },
    { kind: "enum", field: "status", options: STATUSES },
    { kind: "bool", field: "lowMargin" },
    { kind: "range", field: "price", minParam: "price.gte", maxParam: "price.lte" },
    { kind: "range", field: "margin", minParam: "margin.gte", maxParam: "margin.lt" },
  ],
  search: true,
  display: (r) => String(r.name ?? ""),
};

export const dishLines: ResourceDef = {
  path: "dish-lines",
  title: "Recipe lines",
  singular: "recipe line",
  blurb: "Each line is an ingredient and how much of it goes into a dish.",
  fields: [
    { name: "dishId", kind: "ref", ref: "dishes", form: true },
    { name: "ingredientId", kind: "ref", ref: "ingredients", form: true },
    { name: "quantity", kind: "number", form: true, max: 100, places: 3 },
    { name: "lineCost", kind: "number" },
  ],
  filters: [{ kind: "text", field: "ingredientId" }],
  search: false,
  display: (r) => String(r.id),
};

export const RESOURCES: ResourceDef[] = [ingredients, dishes, dishLines];

export const SINGULAR_LABEL: Record<RefPath, string> = { dishes: "Dish", ingredients: "Ingredient" };
