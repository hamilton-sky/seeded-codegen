import { Link, useParams } from "react-router";

import { useList, useListQuery, useRecipe, useRow } from "../lib/data";
import { createDraftStore } from "../lib/drafts";
import { formatValue, nameMap } from "../lib/format";
import type { Dish, DishLine, Ingredient, Option } from "../lib/types";
import { DataTable } from "../components/DataTable";
import { DetailView } from "../components/DetailView";
import { FormView, type FormField } from "../components/FormView";
import { ListView, type FilterSpec } from "../components/ListView";
import { Alert, Busy, buttonVariants } from "../components/ui";

const dishDrafts = createDraftStore();

const SECTIONS: Option[] = [
  { value: "starter", label: "Starter" },
  { value: "main", label: "Main" },
  { value: "dessert", label: "Dessert" },
  { value: "drink", label: "Drink" },
];
const STATUSES: Option[] = [
  { value: "draft", label: "Draft" },
  { value: "on-menu", label: "On menu" },
  { value: "retired", label: "Retired" },
];
const YES_NO_ANY: Option[] = [
  { value: "", label: "Any" },
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

const FILTERS: FilterSpec[] = [
  { id: "section", label: "Section", param: "section", options: [{ value: "", label: "Any" }, ...SECTIONS] },
  { id: "status", label: "Status", param: "status", options: [{ value: "", label: "Any" }, ...STATUSES] },
  { id: "lowMargin", label: "Low margin", param: "lowMargin", options: YES_NO_ANY },
  { id: "price-min", label: "Price from", param: "price.gte" },
  { id: "price-max", label: "Price to", param: "price.lte" },
  { id: "margin-min", label: "Margin from", param: "margin.gte" },
  // The API's margin.lt is exclusive: "to" here means strictly below.
  { id: "margin-max", label: "Margin to", param: "margin.lt" },
];

const FIELDS: FormField[] = [
  { name: "name", kind: "text", required: true },
  { name: "section", kind: "select", required: true, options: SECTIONS },
  { name: "price", kind: "money", required: true, max: 500 },
];

const ACTIONS = [
  { name: "publish", label: "Publish" },
  { name: "retire", label: "Retire" },
  { name: "rework", label: "Rework" },
];

export function DishesListPage() {
  const query = useListQuery();
  const dishes = useList<Dish>("dishes", query);
  return (
    <ListView<Dish>
      path="dishes"
      title="Dishes"
      drafts={dishDrafts}
      filters={FILTERS}
      searchable
      rows={dishes.data}
      isPending={dishes.isPending}
      error={dishes.error}
      rowClass={(dish) => (dish.lowMargin ? "bg-destructive-soft/60" : undefined)}
      columns={[
        { key: "name", cell: (dish) => dish.name },
        { key: "section", cell: (dish) => dish.section },
        { key: "price", cell: (dish) => formatValue(dish.price) },
        { key: "cost", cell: (dish) => formatValue(dish.cost) },
        { key: "margin", cell: (dish) => formatValue(dish.margin) },
        { key: "lowMargin", cell: (dish) => formatValue(dish.lowMargin) },
        { key: "lineCount", cell: (dish) => formatValue(dish.lineCount) },
        { key: "status", cell: (dish) => dish.status },
      ]}
    />
  );
}

export function DishNewPage() {
  return <FormView path="dishes" mode="new" title="New dish" fields={FIELDS} initial={{}} />;
}

export function DishEditPage() {
  const { id = "" } = useParams();
  const dish = useRow<Dish>("dishes", id);
  if (dish.isPending) {
    return <Busy />;
  }
  if (dish.error || !dish.data) {
    return <Alert testid="dishes-alert">{dish.error?.message ?? "Not found"}</Alert>;
  }
  const row = dish.data;
  return (
    <FormView
      key={row.id}
      path="dishes"
      mode="edit"
      id={id}
      title="Edit dish"
      fields={FIELDS}
      initial={{ name: row.name, section: row.section, price: String(row.price) }}
    />
  );
}

function RecipeTable({ dishId }: { dishId: string }) {
  const recipe = useRecipe(dishId);
  const ingredients = useList<Ingredient>("ingredients");
  const names = nameMap(ingredients.data);
  if (recipe.isPending) {
    return <Busy />;
  }
  if (recipe.error) {
    return <Alert testid="dish-lines-alert">{recipe.error.message}</Alert>;
  }
  const lines: DishLine[] = recipe.data ?? [];
  if (lines.length === 0) {
    return (
      <div
        data-testid="dish-lines-empty"
        className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground"
      >
        This dish has no recipe yet.
      </div>
    );
  }
  return (
    <DataTable<DishLine>
      path="dish-lines"
      rows={lines}
      columns={[
        { key: "ingredientId", header: "Ingredient", cell: (line) => names.get(line.ingredientId) ?? line.ingredientId },
        { key: "quantity", cell: (line) => formatValue(line.quantity) },
        { key: "lineCost", cell: (line) => formatValue(line.lineCost) },
      ]}
    />
  );
}

export function DishDetailPage() {
  const { id = "" } = useParams();
  const dish = useRow<Dish>("dishes", id);
  const row = dish.data;
  const rows: [string, string][] | undefined = row
    ? [
        ["Id", row.id],
        ["Name", row.name],
        ["Section", row.section],
        ["Price", formatValue(row.price)],
        ["Cost", formatValue(row.cost)],
        ["Margin", formatValue(row.margin)],
        ["Low margin", formatValue(row.lowMargin)],
        ["Line count", formatValue(row.lineCount)],
        ["Status", row.status],
      ]
    : undefined;
  return (
    <DetailView
      path="dishes"
      id={id}
      title={row ? row.name : "Dish"}
      rows={rows}
      isPending={dish.isPending}
      error={dish.error}
      actions={ACTIONS}
    >
      {row && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold">Recipe</h2>
            <Link to={`/dish-lines/new?dishId=${id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Add line
            </Link>
          </div>
          <RecipeTable dishId={id} />
        </section>
      )}
    </DetailView>
  );
}
