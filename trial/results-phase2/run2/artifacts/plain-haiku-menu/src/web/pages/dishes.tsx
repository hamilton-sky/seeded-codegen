import { create } from "zustand";
import { useEffect, useState, type FormEvent } from "react";
import {
  SECTIONS,
  STATUSES,
  request,
  useChange,
  useDish,
  useDishLines,
  useDishes,
  useIngredients,
  type Dish,
  type DishLine,
  type Section,
} from "../api";
import { labelOf, parseAmount } from "../format";
import { Link, navigate, ui, useLocation } from "../router";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DetailList,
  Field,
  Input,
  Loading,
  PageFrame,
  Select,
  Card,
  cn,
  td,
  th,
} from "../ui";

// The filters the list page reads from its URL. The keys are the API's parameter names.
const FILTER_KEYS = ["section", "status", "lowMargin", "price.gte", "price.lte", "margin.gte", "margin.lt", "q"] as const;

interface FilterState {
  draft: Record<string, string>;
  setDraft: (key: string, value: string) => void;
  replace: (draft: Record<string, string>) => void;
}

// The filter form's draft, per page; Apply moves it into the URL.
const useDishFilters = create<FilterState>()((set) => ({
  draft: {},
  setDraft: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  replace: (draft) => set({ draft }),
}));

interface RecipeDraftState {
  ingredientId: string;
  quantity: string;
  setField: (key: "ingredientId" | "quantity", value: string) => void;
  reset: () => void;
}

// The recipe line being typed on a dish's page.
const useRecipeDraft = create<RecipeDraftState>()((set) => ({
  ingredientId: "",
  quantity: "",
  setField: (key, value) => set(key === "ingredientId" ? { ingredientId: value } : { quantity: value }),
  reset: () => set({ ingredientId: "", quantity: "" }),
}));

// ----- list ----------------------------------------------------------------------------

export function DishList() {
  const location = useLocation();
  const search = location.search;
  const params: Record<string, string> = {};
  for (const key of FILTER_KEYS) params[key] = location.params.get(key) ?? "";
  const { draft, setDraft, replace } = useDishFilters();

  useEffect(() => {
    replace(params);
    // The URL is the source of truth; the draft follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, replace]);

  const list = useDishes(params);

  function apply(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const next: Record<string, string | undefined> = {};
    for (const key of FILTER_KEYS) next[key] = draft[key]?.trim();
    navigate(ui("/dishes", next));
  }

  function clear(): void {
    replace({});
    navigate(ui("/dishes"));
  }

  const filtered = FILTER_KEYS.some((key) => params[key]);

  return (
    <PageFrame
      title="Dishes"
      actions={
        <Button data-testid="dishes-new" onClick={() => navigate(ui("/dishes/new"))}>
          New
        </Button>
      }
    >
      <form
        role="search"
        onSubmit={apply}
        className="grid gap-3 rounded-lg border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field id="dishes-search" label="Search">
          <Input
            id="dishes-search"
            data-testid="dishes-search"
            type="search"
            placeholder="Part of a name"
            value={draft.q ?? ""}
            onChange={(event) => setDraft("q", event.target.value)}
          />
        </Field>
        <Field id="dishes-filter-section" label={labelOf("section")}>
          <Select
            id="dishes-filter-section"
            data-testid="dishes-filter-section"
            value={draft.section ?? ""}
            onChange={(event) => setDraft("section", event.target.value)}
          >
            <option value="">Any</option>
            {SECTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="dishes-filter-status" label={labelOf("status")}>
          <Select
            id="dishes-filter-status"
            data-testid="dishes-filter-status"
            value={draft.status ?? ""}
            onChange={(event) => setDraft("status", event.target.value)}
          >
            <option value="">Any</option>
            {STATUSES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="dishes-filter-lowMargin" label={labelOf("lowMargin")}>
          <Select
            id="dishes-filter-lowMargin"
            data-testid="dishes-filter-lowMargin"
            value={draft.lowMargin ?? ""}
            onChange={(event) => setDraft("lowMargin", event.target.value)}
          >
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </Select>
        </Field>
        <Field id="dishes-filter-price-min" label="Price from">
          <Input
            id="dishes-filter-price-min"
            data-testid="dishes-filter-price-min"
            type="text"
            inputMode="decimal"
            value={draft["price.gte"] ?? ""}
            onChange={(event) => setDraft("price.gte", event.target.value)}
          />
        </Field>
        <Field id="dishes-filter-price-max" label="Price to">
          <Input
            id="dishes-filter-price-max"
            data-testid="dishes-filter-price-max"
            type="text"
            inputMode="decimal"
            value={draft["price.lte"] ?? ""}
            onChange={(event) => setDraft("price.lte", event.target.value)}
          />
        </Field>
        <Field id="dishes-filter-margin-min" label="Margin from">
          <Input
            id="dishes-filter-margin-min"
            data-testid="dishes-filter-margin-min"
            type="text"
            inputMode="decimal"
            value={draft["margin.gte"] ?? ""}
            onChange={(event) => setDraft("margin.gte", event.target.value)}
          />
        </Field>
        <Field id="dishes-filter-margin-max" label="Margin to">
          <Input
            id="dishes-filter-margin-max"
            data-testid="dishes-filter-margin-max"
            type="text"
            inputMode="decimal"
            value={draft["margin.lt"] ?? ""}
            onChange={(event) => setDraft("margin.lt", event.target.value)}
          />
        </Field>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Apply</Button>
          <Button variant="outline" data-testid="dishes-clear-filters" onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      <div aria-busy={list.isPending ? "true" : undefined}>
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <Alert testId="dishes-alert">{list.error.message}</Alert>
        ) : list.data.length === 0 ? (
          <div
            data-testid="dishes-empty"
            className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground"
          >
            {filtered ? "No dishes match these filters. Clear them to see every dish." : "No dishes yet."}
          </div>
        ) : (
          <DataTable testId="dishes-table">
            <thead className="border-b border-border">
              <tr>
                <th className={th}>{labelOf("name")}</th>
                <th className={th}>{labelOf("section")}</th>
                <th className={th}>{labelOf("price")}</th>
                <th className={th}>{labelOf("cost")}</th>
                <th className={th}>{labelOf("margin")}</th>
                <th className={th}>{labelOf("lowMargin")}</th>
                <th className={th}>{labelOf("lineCount")}</th>
                <th className={th}>{labelOf("status")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`dishes-row-${row.id}`}
                  className={cn(
                    "border-t border-border transition-colors hover:bg-accent/60",
                    row.lowMargin && "bg-destructive/5 shadow-[inset_3px_0_0_var(--destructive)]",
                  )}
                >
                  <td className={td}>
                    <Link to={ui(`/dishes/${row.id}`)} className="font-medium text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className={td}>{row.section}</td>
                  <td className={td}>{String(row.price)}</td>
                  <td className={td}>{String(row.cost)}</td>
                  <td className={td}>{String(row.margin)}</td>
                  <td className={td}>
                    {row.lowMargin ? <Badge tone="danger">Yes</Badge> : "No"}
                  </td>
                  <td className={td}>{String(row.lineCount)}</td>
                  <td className={td}>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>
    </PageFrame>
  );
}

// ----- detail --------------------------------------------------------------------------

export function DishDetail({ id }: { id: string }) {
  const dish = useDish(id);
  const lines = useDishLines(id);
  const ingredients = useIngredients();
  const remove = useChange(() => request<void>("DELETE", `/dishes/${encodeURIComponent(id)}`));
  const move = useChange((action: string) =>
    request<Dish>("POST", `/dishes/${encodeURIComponent(id)}/${action}`),
  );
  const addLine = useChange((body: { dishId: string; ingredientId: string; quantity: number }) =>
    request<DishLine>("POST", "/dish-lines", body),
  );
  const dropLine = useChange((lineId: string) => request<void>("DELETE", `/dish-lines/${lineId}`));
  const draft = useRecipeDraft();
  const { reset } = draft;
  const [confirming, setConfirming] = useState(false);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    reset();
    setLineErrors({});
  }, [id, reset]);

  if (dish.isPending) {
    return (
      <PageFrame title="Dish">
        <Loading />
      </PageFrame>
    );
  }
  if (dish.isError) {
    return (
      <PageFrame title="Dish">
        <Alert testId="dishes-alert">{dish.error.message}</Alert>
      </PageFrame>
    );
  }

  const row = dish.data;
  const onMenu = row.status === "on-menu";
  const failure = move.error ?? remove.error ?? addLine.error ?? dropLine.error;
  const names = new Map<string, string>(
    (ingredients.data ?? []).map((ingredient): [string, string] => [ingredient.id, ingredient.name]),
  );

  function confirmDelete(): void {
    remove.mutate(undefined, {
      onSuccess: () => navigate(ui("/dishes")),
      onError: () => setConfirming(false),
    });
  }

  function addRecipeLine(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!draft.ingredientId) next.ingredientId = "Choose an ingredient.";
    const quantity = parseAmount(draft.quantity, 100, 3);
    if (quantity === null) next.quantity = "Enter an amount above 0 and at most 100, with up to three decimals.";
    setLineErrors(next);
    if (Object.keys(next).length > 0) return;
    addLine.mutate(
      { dishId: id, ingredientId: draft.ingredientId, quantity: quantity ?? 0 },
      { onSuccess: () => reset() },
    );
  }

  const moves: { action: string; label: string; enabled: boolean }[] = [
    { action: "publish", label: "Publish", enabled: row.status === "draft" },
    { action: "retire", label: "Retire", enabled: onMenu },
    { action: "rework", label: "Rework", enabled: row.status !== "draft" },
  ];

  return (
    <PageFrame
      title={row.name}
      actions={
        <>
          <Button variant="outline" data-testid="dishes-edit" onClick={() => navigate(ui(`/dishes/${row.id}/edit`))}>
            Edit
          </Button>
          <Button variant="destructive" data-testid="dishes-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      {failure ? <Alert testId="dishes-alert">{failure.message}</Alert> : null}

      <DetailList
        testId="dishes-detail"
        rows={[
          ["Id", row.id],
          [labelOf("name"), row.name],
          [labelOf("section"), row.section],
          [labelOf("price"), String(row.price)],
          [labelOf("cost"), String(row.cost)],
          [labelOf("margin"), String(row.margin)],
          [labelOf("lowMargin"), row.lowMargin ? <Badge tone="danger">Yes</Badge> : "No"],
          [labelOf("lineCount"), String(row.lineCount)],
          [labelOf("status"), row.status],
        ]}
      />

      <Card className="space-y-3 p-5">
        <h2 className="text-lg font-semibold">Menu</h2>
        <p className="text-sm text-muted-foreground">
          A dish goes on the menu with a recipe and a margin at or above 65%. A dish on the menu cannot have its
          recipe changed until it is reworked back to a draft.
        </p>
        <div className="flex flex-wrap gap-2">
          {moves.map((item) => (
            <Button
              key={item.action}
              variant={item.action === "publish" ? "default" : "outline"}
              data-testid={`dishes-action-${item.action}`}
              disabled={move.isPending || !item.enabled}
              onClick={() => move.mutate(item.action)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-lg font-semibold">Recipe</h2>
        {(lines.data ?? []).length === 0 ? (
          <div data-testid="dish-lines-empty" className="text-sm text-muted-foreground">
            No ingredients yet.
          </div>
        ) : (
          <DataTable testId="dish-lines-table">
            <thead className="border-b border-border">
              <tr>
                <th className={th}>Ingredient</th>
                <th className={th}>{labelOf("quantity")}</th>
                <th className={th}>{labelOf("lineCost")}</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(lines.data ?? []).map((line) => (
                <tr key={line.id} data-testid={`dish-lines-row-${line.id}`} className="border-t border-border">
                  <td className={td}>{names.get(line.ingredientId) ?? line.ingredientId}</td>
                  <td className={td}>{String(line.quantity)}</td>
                  <td className={td}>{String(line.lineCost)}</td>
                  <td className={cn(td, "text-right")}>
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid={`dish-lines-delete-${line.id}`}
                      disabled={onMenu || dropLine.isPending}
                      onClick={() => dropLine.mutate(line.id)}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}

        <form
          onSubmit={addRecipeLine}
          noValidate
          className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_9rem_auto] sm:items-end"
        >
          <Field id="dish-lines-field-ingredientId" label="Ingredient" error={lineErrors.ingredientId}>
            <Select
              id="dish-lines-field-ingredientId"
              data-testid="dish-lines-field-ingredientId"
              value={draft.ingredientId}
              disabled={onMenu}
              aria-invalid={lineErrors.ingredientId ? true : undefined}
              onChange={(event) => draft.setField("ingredientId", event.target.value)}
            >
              <option value="" />
              {(ingredients.data ?? []).map((ingredient) => (
                <option key={ingredient.id} value={ingredient.id}>
                  {ingredient.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="dish-lines-field-quantity" label="Quantity" error={lineErrors.quantity}>
            <Input
              id="dish-lines-field-quantity"
              data-testid="dish-lines-field-quantity"
              type="text"
              inputMode="decimal"
              value={draft.quantity}
              disabled={onMenu}
              aria-invalid={lineErrors.quantity ? true : undefined}
              onChange={(event) => draft.setField("quantity", event.target.value)}
            />
          </Field>
          <Button type="submit" data-testid="dish-lines-add" disabled={onMenu || addLine.isPending}>
            Add line
          </Button>
        </form>
        {onMenu ? (
          <p className="text-sm text-muted-foreground">Take the dish back to draft to change its recipe.</p>
        ) : null}
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Delete this dish?"
        message="Its recipe goes with it. A dish on the menu cannot be deleted."
        confirmTestId="dishes-confirm-delete"
        busy={remove.isPending}
        onConfirm={confirmDelete}
        onCancel={() => setConfirming(false)}
      />
    </PageFrame>
  );
}

// ----- form ----------------------------------------------------------------------------

export function DishNew() {
  return (
    <PageFrame title="New dish">
      <DishForm mode="new" />
    </PageFrame>
  );
}

export function DishEdit({ id }: { id: string }) {
  const query = useDish(id);
  if (query.isPending) {
    return (
      <PageFrame title="Edit dish">
        <Loading />
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Edit dish">
        <Alert testId="dishes-alert">{query.error.message}</Alert>
      </PageFrame>
    );
  }
  return (
    <PageFrame title="Edit dish">
      <DishForm key={query.data.id} mode="edit" initial={query.data} />
    </PageFrame>
  );
}

function DishForm({ mode, initial }: { mode: "new" | "edit"; initial?: Dish }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [section, setSection] = useState<string>(initial?.section ?? "");
  const [price, setPrice] = useState(initial ? String(initial.price) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useChange((input: { method: string; path: string; body: unknown }) =>
    request<Dish>(input.method, input.path, input.body),
  );

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Enter a name.";
    if (!(SECTIONS as readonly string[]).includes(section)) next.section = "Choose a section.";
    const priceValue = parseAmount(price, 500, 2);
    if (priceValue === null) next.price = "Enter an amount above 0 and at most 500, in whole cents.";
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    const body = { name: name.trim(), section: section as Section, price: priceValue };
    const path = mode === "new" ? "/dishes" : `/dishes/${encodeURIComponent(initial?.id ?? "")}`;
    save.mutate(
      { method: mode === "new" ? "POST" : "PATCH", path, body },
      {
        onSuccess: (row) => navigate(ui(`/dishes/${row.id}`)),
        onError: (error) => setFormError(error.message),
      },
    );
  }

  const prefix = "dishes-field";
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-5 rounded-lg border border-border bg-card p-6 shadow-sm">
      {formError ? <Alert testId="dishes-form-error">{formError}</Alert> : null}

      <Field id={`${prefix}-name`} label={labelOf("name")} error={errors.name}>
        <Input
          id={`${prefix}-name`}
          data-testid={`${prefix}-name`}
          type="text"
          value={name}
          aria-invalid={errors.name ? true : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      <Field id={`${prefix}-section`} label={labelOf("section")} error={errors.section}>
        <Select
          id={`${prefix}-section`}
          data-testid={`${prefix}-section`}
          value={section}
          aria-invalid={errors.section ? true : undefined}
          onChange={(event) => setSection(event.target.value)}
        >
          <option value="" />
          {SECTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      </Field>

      <Field id={`${prefix}-price`} label={labelOf("price")} error={errors.price}>
        <Input
          id={`${prefix}-price`}
          data-testid={`${prefix}-price`}
          type="text"
          inputMode="decimal"
          value={price}
          aria-invalid={errors.price ? true : undefined}
          onChange={(event) => setPrice(event.target.value)}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={() => navigate(ui("/dishes"))}>
          Cancel
        </Button>
        <Button type="submit" data-testid="dishes-submit" disabled={save.isPending}>
          {mode === "new" ? "Create" : "Save"}
        </Button>
      </div>
    </form>
  );
}
