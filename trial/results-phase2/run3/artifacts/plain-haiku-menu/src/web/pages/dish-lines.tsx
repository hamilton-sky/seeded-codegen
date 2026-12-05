import { useMemo } from "react";
import { useParams, useSearchParams } from "react-router";

import { useList, useListQuery, useRow } from "../lib/data";
import { createDraftStore } from "../lib/drafts";
import { formatValue, nameMap } from "../lib/format";
import type { Dish, DishLine, Ingredient } from "../lib/types";
import { Alert, Busy } from "../components/ui";
import { DetailView } from "../components/DetailView";
import { FormView, type FormField } from "../components/FormView";
import { ListView, type FilterSpec } from "../components/ListView";

const lineDrafts = createDraftStore();

export function DishLinesListPage() {
  const query = useListQuery();
  const lines = useList<DishLine>("dish-lines", query);
  const dishes = useList<Dish>("dishes");
  const ingredients = useList<Ingredient>("ingredients");
  const dishNames = useMemo(() => nameMap(dishes.data), [dishes.data]);
  const ingredientNames = useMemo(() => nameMap(ingredients.data), [ingredients.data]);
  const filters = useMemo<FilterSpec[]>(
    () => [
      {
        id: "ingredientId",
        label: "Ingredient",
        param: "ingredientId",
        options: [{ value: "", label: "Any" }, ...(ingredients.data ?? []).map((i) => ({ value: i.id, label: i.name }))],
      },
    ],
    [ingredients.data],
  );
  return (
    <ListView<DishLine>
      path="dish-lines"
      title="Dish lines"
      drafts={lineDrafts}
      filters={filters}
      searchable={false}
      rows={lines.data}
      isPending={lines.isPending}
      error={lines.error}
      columns={[
        { key: "dishId", header: "Dish", cell: (line) => dishNames.get(line.dishId) ?? line.dishId },
        { key: "ingredientId", header: "Ingredient", cell: (line) => ingredientNames.get(line.ingredientId) ?? line.ingredientId },
        { key: "quantity", cell: (line) => formatValue(line.quantity) },
        { key: "lineCost", cell: (line) => formatValue(line.lineCost) },
      ]}
    />
  );
}

function lineFields(dishes: Dish[], ingredients: Ingredient[], dishEditable: boolean, dishLabel: string): FormField[] {
  const dishField: FormField = dishEditable
    ? { name: "dishId", label: "Dish", kind: "select", required: true, options: dishes.map((d) => ({ value: d.id, label: d.name })) }
    : { name: "dishId", label: "Dish", kind: "readonly", display: dishLabel };
  return [
    dishField,
    {
      name: "ingredientId",
      label: "Ingredient",
      kind: "select",
      required: true,
      options: ingredients.map((i) => ({ value: i.id, label: i.name })),
    },
    { name: "quantity", label: "Quantity", kind: "qty", required: true, max: 100 },
  ];
}

export function DishLineNewPage() {
  const [searchParams] = useSearchParams();
  const dishes = useList<Dish>("dishes");
  const ingredients = useList<Ingredient>("ingredients");
  if (dishes.isPending || ingredients.isPending) {
    return <Busy />;
  }
  const error = dishes.error ?? ingredients.error;
  if (error) {
    return <Alert testid="dish-lines-alert">{error.message}</Alert>;
  }
  return (
    <FormView
      path="dish-lines"
      mode="new"
      title="New recipe line"
      fields={lineFields(dishes.data ?? [], ingredients.data ?? [], true, "")}
      initial={{ dishId: searchParams.get("dishId") ?? "" }}
    />
  );
}

export function DishLineEditPage() {
  const { id = "" } = useParams();
  const line = useRow<DishLine>("dish-lines", id);
  const dishes = useList<Dish>("dishes");
  const ingredients = useList<Ingredient>("ingredients");
  if (line.isPending || dishes.isPending || ingredients.isPending) {
    return <Busy />;
  }
  const error = line.error ?? dishes.error ?? ingredients.error;
  if (error || !line.data) {
    return <Alert testid="dish-lines-alert">{error?.message ?? "Not found"}</Alert>;
  }
  const row = line.data;
  const dishLabel = dishes.data?.find((d) => d.id === row.dishId)?.name ?? row.dishId;
  return (
    <FormView
      key={row.id}
      path="dish-lines"
      mode="edit"
      id={id}
      title="Edit recipe line"
      fields={lineFields(dishes.data ?? [], ingredients.data ?? [], false, dishLabel)}
      initial={{ dishId: row.dishId, ingredientId: row.ingredientId, quantity: String(row.quantity) }}
    />
  );
}

export function DishLineDetailPage() {
  const { id = "" } = useParams();
  const line = useRow<DishLine>("dish-lines", id);
  const dishes = useList<Dish>("dishes");
  const ingredients = useList<Ingredient>("ingredients");
  const row = line.data;
  const rows: [string, string][] | undefined = row
    ? [
        ["Id", row.id],
        ["Dish", dishes.data?.find((d) => d.id === row.dishId)?.name ?? row.dishId],
        ["Ingredient", ingredients.data?.find((i) => i.id === row.ingredientId)?.name ?? row.ingredientId],
        ["Quantity", formatValue(row.quantity)],
        ["Line cost", formatValue(row.lineCost)],
      ]
    : undefined;
  return (
    <DetailView
      path="dish-lines"
      id={id}
      title="Recipe line"
      rows={rows}
      isPending={line.isPending}
      error={line.error}
    />
  );
}
