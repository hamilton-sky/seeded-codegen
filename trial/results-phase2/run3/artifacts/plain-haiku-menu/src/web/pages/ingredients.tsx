import { useParams } from "react-router";

import { useList, useListQuery, useRow } from "../lib/data";
import { createDraftStore } from "../lib/drafts";
import { formatValue } from "../lib/format";
import type { Ingredient, Option } from "../lib/types";
import { Alert, Busy } from "../components/ui";
import { DetailView } from "../components/DetailView";
import { FormView, type FormField } from "../components/FormView";
import { ListView, type FilterSpec } from "../components/ListView";

const ingredientDrafts = createDraftStore();

const UNITS: Option[] = [
  { value: "kg", label: "kg" },
  { value: "l", label: "l" },
  { value: "each", label: "each" },
];

const FILTERS: FilterSpec[] = [
  { id: "unit", label: "Unit", param: "unit", options: [{ value: "", label: "Any" }, ...UNITS] },
];

const FIELDS: FormField[] = [
  { name: "name", kind: "text", required: true },
  { name: "unit", kind: "select", required: true, options: UNITS },
  { name: "costPerUnit", label: "Cost per unit", kind: "money", required: true, max: 1000 },
];

export function IngredientsListPage() {
  const query = useListQuery();
  const ingredients = useList<Ingredient>("ingredients", query);
  return (
    <ListView<Ingredient>
      path="ingredients"
      title="Ingredients"
      drafts={ingredientDrafts}
      filters={FILTERS}
      searchable
      rows={ingredients.data}
      isPending={ingredients.isPending}
      error={ingredients.error}
      columns={[
        { key: "name", cell: (item) => item.name },
        { key: "unit", cell: (item) => item.unit },
        { key: "costPerUnit", header: "Cost per unit", cell: (item) => formatValue(item.costPerUnit) },
      ]}
    />
  );
}

export function IngredientNewPage() {
  return <FormView path="ingredients" mode="new" title="New ingredient" fields={FIELDS} initial={{}} />;
}

export function IngredientEditPage() {
  const { id = "" } = useParams();
  const ingredient = useRow<Ingredient>("ingredients", id);
  if (ingredient.isPending) {
    return <Busy />;
  }
  if (ingredient.error || !ingredient.data) {
    return <Alert testid="ingredients-alert">{ingredient.error?.message ?? "Not found"}</Alert>;
  }
  const row = ingredient.data;
  return (
    <FormView
      key={row.id}
      path="ingredients"
      mode="edit"
      id={id}
      title="Edit ingredient"
      fields={FIELDS}
      initial={{ name: row.name, unit: row.unit, costPerUnit: String(row.costPerUnit) }}
    />
  );
}

export function IngredientDetailPage() {
  const { id = "" } = useParams();
  const ingredient = useRow<Ingredient>("ingredients", id);
  const row = ingredient.data;
  const rows: [string, string][] | undefined = row
    ? [
        ["Id", row.id],
        ["Name", row.name],
        ["Unit", row.unit],
        ["Cost per unit", formatValue(row.costPerUnit)],
      ]
    : undefined;
  return (
    <DetailView
      path="ingredients"
      id={id}
      title={row ? row.name : "Ingredient"}
      rows={rows}
      isPending={ingredient.isPending}
      error={ingredient.error}
    />
  );
}
