import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, navigate, useLocation } from "../lib/router";
import {
  api,
  ApiError,
  withQuery,
  type Dish,
  type DishLine,
  type DishStatus,
  type Ingredient,
  type Section,
} from "../lib/api";
import { emptyDishFilters, useDishFilters, useRecipeDraft, type DishFilters } from "../lib/stores";
import { parseDecimal } from "../lib/utils";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Loading,
  PageHeader,
  Select,
} from "../components/ui";

const SECTIONS: Section[] = ["starter", "main", "dessert", "drink"];
const STATUSES: DishStatus[] = ["draft", "on-menu", "retired"];

const STATUS_LABEL: Record<DishStatus, string> = {
  draft: "draft",
  "on-menu": "on menu",
  retired: "retired",
};

function filtersFromUrl(search: URLSearchParams): DishFilters {
  return {
    section: search.get("section") ?? "",
    status: search.get("status") ?? "",
    lowMargin: search.get("lowMargin") ?? "",
    priceMin: search.get("price.gte") ?? "",
    priceMax: search.get("price.lte") ?? "",
    marginMin: search.get("margin.gte") ?? "",
    marginMax: search.get("margin.lte") ?? "",
    q: search.get("q") ?? "",
  };
}

function urlFromFilters(f: DishFilters): string {
  return withQuery("/ui/dishes", {
    section: f.section,
    status: f.status,
    lowMargin: f.lowMargin,
    "price.gte": f.priceMin.trim(),
    "price.lte": f.priceMax.trim(),
    "margin.gte": f.marginMin.trim(),
    "margin.lte": f.marginMax.trim(),
    q: f.q.trim(),
  });
}

function apiQueryFromUrl(search: URLSearchParams): string {
  const keys = ["section", "status", "lowMargin", "price.gte", "price.lte", "margin.gte", "margin.lte", "q"];
  const out = new URLSearchParams();
  for (const key of keys) {
    const value = search.get(key);
    if (value) out.set(key, value);
  }
  const qs = out.toString();
  return qs === "" ? "" : `?${qs}`;
}

export function DishList() {
  const { search } = useLocation();
  const qs = search.toString();
  const draft = useDishFilters((state) => state.draft);
  const setDraft = useDishFilters((state) => state.setDraft);
  const replaceDraft = useDishFilters((state) => state.replaceDraft);

  useEffect(() => {
    replaceDraft(filtersFromUrl(search));
  }, [qs]);

  const apiQuery = apiQueryFromUrl(search);
  const list = useQuery({
    queryKey: ["dishes", apiQuery],
    queryFn: () => api<Dish[]>("GET", `/dishes${apiQuery}`),
  });
  const filtered = apiQuery !== "";

  const clear = () => {
    replaceDraft(emptyDishFilters);
    navigate("/ui/dishes");
  };

  return (
    <section>
      <PageHeader
        title="Dishes"
        action={
          <Button data-testid="dishes-new" onClick={() => navigate("/ui/dishes/new")}>
            New
          </Button>
        }
      />

      <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(urlFromFilters(draft)); }} className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field id="dishes-filter-section" label="Section">
          <Select id="dishes-filter-section" data-testid="dishes-filter-section" value={draft.section} onChange={(e) => setDraft({ section: e.target.value })}>
            <option value="">Any</option>
            {SECTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="dishes-filter-status" label="Status">
          <Select id="dishes-filter-status" data-testid="dishes-filter-status" value={draft.status} onChange={(e) => setDraft({ status: e.target.value })}>
            <option value="">Any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="dishes-filter-lowMargin" label="Low margin">
          <Select id="dishes-filter-lowMargin" data-testid="dishes-filter-lowMargin" value={draft.lowMargin} onChange={(e) => setDraft({ lowMargin: e.target.value })}>
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </Select>
        </Field>
        <Field id="dishes-search" label="Search">
          <Input id="dishes-search" data-testid="dishes-search" type="search" placeholder="Name contains…" value={draft.q} onChange={(e) => setDraft({ q: e.target.value })} />
        </Field>
        <Field id="dishes-filter-price-min" label="Price from">
          <Input id="dishes-filter-price-min" data-testid="dishes-filter-price-min" inputMode="decimal" value={draft.priceMin} onChange={(e) => setDraft({ priceMin: e.target.value })} />
        </Field>
        <Field id="dishes-filter-price-max" label="Price to">
          <Input id="dishes-filter-price-max" data-testid="dishes-filter-price-max" inputMode="decimal" value={draft.priceMax} onChange={(e) => setDraft({ priceMax: e.target.value })} />
        </Field>
        <Field id="dishes-filter-margin-min" label="Margin from">
          <Input id="dishes-filter-margin-min" data-testid="dishes-filter-margin-min" inputMode="decimal" value={draft.marginMin} onChange={(e) => setDraft({ marginMin: e.target.value })} />
        </Field>
        <Field id="dishes-filter-margin-max" label="Margin to">
          <Input id="dishes-filter-margin-max" data-testid="dishes-filter-margin-max" inputMode="decimal" value={draft.marginMax} onChange={(e) => setDraft({ marginMax: e.target.value })} />
        </Field>
        <div className="col-span-2 flex gap-2 md:col-span-4">
          <Button type="submit" variant="outline">
            Apply
          </Button>
          <Button variant="ghost" data-testid="dishes-clear-filters" onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <Alert data-testid="dishes-alert">{list.error.message}</Alert>
      ) : list.data.length === 0 ? (
        <Card data-testid="dishes-empty" className="p-8 text-center text-sm text-muted">
          {filtered ? "No dishes match these filters." : "No dishes yet."}
          {filtered ? (
            <div className="mt-3">
              <Button variant="outline" size="sm" onClick={clear}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table data-testid="dishes-table" className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Section</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Cost</th>
                <th className="px-4 py-3 font-medium">Margin</th>
                <th className="px-4 py-3 font-medium">Low margin</th>
                <th className="px-4 py-3 font-medium">Line count</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`dishes-row-${row.id}`}
                  className={
                    row.lowMargin
                      ? "border-b border-border/60 bg-danger-surface/70 last:border-0"
                      : "border-b border-border/60 transition-colors last:border-0 hover:bg-muted-surface/60"
                  }
                >
                  <td className="px-4 py-3">
                    <Link to={`/ui/dishes/${row.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{row.section}</td>
                  <td className="px-4 py-3">{row.price}</td>
                  <td className="px-4 py-3">{row.cost}</td>
                  <td className="px-4 py-3">{row.margin}%</td>
                  <td className="px-4 py-3">
                    {row.lowMargin ? <Badge tone="danger">Below floor</Badge> : <span className="text-muted">No</span>}
                  </td>
                  <td className="px-4 py-3">{row.lineCount}</td>
                  <td className="px-4 py-3">{STATUS_LABEL[row.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}

function invalidateAll(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries();
}

export function DishDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const recipe = useRecipeDraft((state) => state.draft);
  const setRecipe = useRecipeDraft((state) => state.setDraft);
  const resetRecipe = useRecipeDraft((state) => state.reset);
  const [recipeError, setRecipeError] = useState<string | null>(null);

  const dish = useQuery({ queryKey: ["dish", id], queryFn: () => api<Dish>("GET", `/dishes/${id}`) });
  const lines = useQuery({
    queryKey: ["dish-lines", id],
    queryFn: () => api<DishLine[]>("GET", `/dishes/${id}/dish-lines`),
    enabled: dish.isSuccess,
  });
  const ingredients = useQuery({
    queryKey: ["ingredients", ""],
    queryFn: () => api<Ingredient[]>("GET", "/ingredients"),
  });

  const move = useMutation({
    mutationFn: (action: "publish" | "retire" | "rework") => api<Dish>("POST", `/dishes/${id}/${action}`),
    onSuccess: (row) => {
      queryClient.setQueryData(["dish", id], row);
      invalidateAll(queryClient);
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/dishes/${id}`),
    onSuccess: () => {
      invalidateAll(queryClient);
      navigate("/ui/dishes");
    },
    onError: () => setConfirmOpen(false),
  });

  const addLine = useMutation({
    mutationFn: (body: { dishId: string; ingredientId: string; quantity: number }) =>
      api<DishLine>("POST", "/dish-lines", body),
    onSuccess: () => {
      resetRecipe();
      invalidateAll(queryClient);
    },
  });

  const removeLine = useMutation({
    mutationFn: (lineId: string) => api<void>("DELETE", `/dish-lines/${lineId}`),
    onSuccess: () => invalidateAll(queryClient),
  });

  if (dish.isPending) return <Loading />;
  if (dish.isError) return <Alert data-testid="dishes-alert">{dish.error.message}</Alert>;

  const row = dish.data;
  const editable = row.status !== "on-menu";
  const ingredientName = (ingredientId: string): string =>
    ingredients.data?.find((i) => i.id === ingredientId)?.name ?? ingredientId;

  const actions: Array<{ action: "publish" | "retire" | "rework"; label: string }> = [];
  if (row.status === "draft") actions.push({ action: "publish", label: "Publish" });
  if (row.status === "on-menu" || row.status === "retired") actions.push({ action: "rework", label: "Back to draft" });
  if (row.status !== "retired") actions.push({ action: "retire", label: "Retire" });

  const submitLine = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const quantity = parseDecimal(recipe.quantity, 3);
    if (recipe.ingredientId === "") {
      setRecipeError("Choose an ingredient");
      return;
    }
    if (quantity === null || quantity <= 0 || quantity > 100) {
      setRecipeError("Quantity must be more than 0 and at most 100, with at most 3 decimals");
      return;
    }
    setRecipeError(null);
    addLine.mutate({ dishId: id, ingredientId: recipe.ingredientId, quantity });
  };

  const moveError = move.error instanceof ApiError ? move.error.message : null;
  const removeError = remove.error instanceof ApiError ? remove.error.message : null;

  return (
    <section>
      <PageHeader
        title={row.name}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" data-testid="dishes-edit" onClick={() => navigate(`/ui/dishes/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="dishes-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {moveError || removeError ? (
        <Alert data-testid="dishes-alert" className="mb-4">
          {moveError ?? removeError}
        </Alert>
      ) : null}

      <Card className="mb-6 p-6">
        <dl data-testid="dishes-detail" className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-xs">{row.id}</dd>
          <dt className="text-muted">Name</dt>
          <dd>{row.name}</dd>
          <dt className="text-muted">Section</dt>
          <dd>{row.section}</dd>
          <dt className="text-muted">Price</dt>
          <dd>{row.price}</dd>
          <dt className="text-muted">Cost</dt>
          <dd>{row.cost}</dd>
          <dt className="text-muted">Margin</dt>
          <dd>{row.margin}%</dd>
          <dt className="text-muted">Low margin</dt>
          <dd>{row.lowMargin ? "Yes" : "No"}</dd>
          <dt className="text-muted">Line count</dt>
          <dd>{row.lineCount}</dd>
          <dt className="text-muted">Status</dt>
          <dd>{STATUS_LABEL[row.status]}</dd>
        </dl>
        {actions.length > 0 ? (
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-4">
            {actions.map((item) => (
              <Button
                key={item.action}
                variant={item.action === "retire" ? "outline" : "default"}
                data-testid={`dishes-action-${item.action}`}
                disabled={move.isPending}
                onClick={() => move.mutate(item.action)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        ) : null}
      </Card>

      <h2 className="mb-3 font-serif text-xl font-semibold">Recipe</h2>
      {editable ? null : (
        <p className="mb-3 text-sm text-muted">The dish is on the menu. Take it back to draft to change its recipe.</p>
      )}
      {lines.isPending ? (
        <Loading />
      ) : lines.isError ? (
        <Alert data-testid="dish-lines-alert">{lines.error.message}</Alert>
      ) : lines.data.length === 0 ? (
        <Card data-testid="dish-lines-empty" className="mb-4 p-6 text-center text-sm text-muted">
          No ingredients in the recipe yet.
        </Card>
      ) : (
        <Card className="mb-4 overflow-x-auto">
          <table data-testid="dish-lines-table" className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Ingredient</th>
                <th className="px-4 py-3 font-medium">Quantity</th>
                <th className="px-4 py-3 font-medium">Line cost</th>
                <th className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.data.map((line) => (
                <tr key={line.id} data-testid={`dish-lines-row-${line.id}`} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3">{ingredientName(line.ingredientId)}</td>
                  <td className="px-4 py-3">{line.quantity}</td>
                  <td className="px-4 py-3">{line.lineCost}</td>
                  <td className="px-4 py-3 text-right">
                    {editable ? (
                      <Button variant="ghost" size="sm" data-testid={`dish-lines-remove-${line.id}`} disabled={removeLine.isPending} onClick={() => removeLine.mutate(line.id)}>
                        Remove
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {removeLine.isError ? <Alert data-testid="dish-lines-alert" className="mb-4">{removeLine.error.message}</Alert> : null}

      {editable ? (
        <Card className="max-w-2xl p-5">
          <form noValidate onSubmit={submitLine} className="flex flex-wrap items-end gap-3">
            <div className="min-w-48 flex-1">
              <Field id="dish-lines-add-ingredient" label="Ingredient">
                <Select
                  id="dish-lines-add-ingredient"
                  data-testid="dish-lines-add-ingredient"
                  value={recipe.ingredientId}
                  onChange={(e) => setRecipe({ ingredientId: e.target.value })}
                >
                  <option value=""></option>
                  {(ingredients.data ?? []).map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="w-36">
              <Field id="dish-lines-add-quantity" label="Quantity">
                <Input
                  id="dish-lines-add-quantity"
                  data-testid="dish-lines-add-quantity"
                  inputMode="decimal"
                  value={recipe.quantity}
                  onChange={(e) => setRecipe({ quantity: e.target.value })}
                />
              </Field>
            </div>
            <Button type="submit" variant="outline" data-testid="dish-lines-add" disabled={addLine.isPending}>
              Add line
            </Button>
            {recipeError || addLine.isError ? (
              <Alert data-testid="dish-lines-form-error" className="w-full">
                {recipeError ?? (addLine.error instanceof ApiError ? addLine.error.message : "")}
              </Alert>
            ) : null}
          </form>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this dish?"
        message="Its recipe is deleted with it."
        confirmLabel="Delete"
        confirmTestId="dishes-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmOpen(false)}
      />
    </section>
  );
}

export function DishEdit({ id }: { id: string }) {
  const dish = useQuery({ queryKey: ["dish", id], queryFn: () => api<Dish>("GET", `/dishes/${id}`) });
  if (dish.isPending) return <Loading />;
  if (dish.isError) return <Alert data-testid="dishes-alert">{dish.error.message}</Alert>;
  return <DishForm current={dish.data} />;
}

export function DishForm({ current }: { current?: Dish }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(current?.name ?? "");
  const [section, setSection] = useState<string>(current?.section ?? "");
  const [price, setPrice] = useState(current ? String(current.price) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: { name: string; section: Section; price: number }) =>
      current
        ? api<Dish>("PATCH", `/dishes/${current.id}`, body)
        : api<Dish>("POST", "/dishes", body),
    onSuccess: (row) => {
      invalidateAll(queryClient);
      navigate(`/ui/dishes/${row.id}`);
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim() === "") next.name = "Enter a name";
    if (section === "") next.section = "Choose a section";
    const value = parseDecimal(price, 2);
    if (value === null) next.price = "Enter euros with at most 2 decimals, such as 12.50";
    else if (value <= 0 || value > 500) next.price = "Must be more than 0 and at most 500";
    setErrors(next);
    if (value === null || Object.keys(next).length > 0) return;
    save.mutate({ name: name.trim(), section: section as Section, price: value });
  };

  const serverError = save.error instanceof ApiError ? save.error.message : null;

  return (
    <section>
      <PageHeader title={current ? `Edit ${current.name}` : "New dish"} />
      <Card className="max-w-xl p-6">
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          {serverError ? <Alert data-testid="dishes-form-error">{serverError}</Alert> : null}
          <Field id="dishes-field-name" label="Name" error={errors.name}>
            <Input id="dishes-field-name" data-testid="dishes-field-name" value={name} aria-invalid={errors.name ? true : undefined} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="dishes-field-section" label="Section" error={errors.section}>
            <Select id="dishes-field-section" data-testid="dishes-field-section" value={section} aria-invalid={errors.section ? true : undefined} onChange={(e) => setSection(e.target.value)}>
              <option value=""></option>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="dishes-field-price" label="Price" error={errors.price}>
            <Input id="dishes-field-price" data-testid="dishes-field-price" inputMode="decimal" value={price} aria-invalid={errors.price ? true : undefined} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="dishes-submit" disabled={save.isPending}>
              {current ? "Save" : "Create"}
            </Button>
            <Button variant="ghost" onClick={() => window.history.back()}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}
