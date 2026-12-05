import { create } from "zustand";
import { useEffect, useState, type FormEvent } from "react";
import {
  UNITS,
  request,
  useChange,
  useIngredient,
  useIngredients,
  type Ingredient,
  type Unit,
} from "../api";
import { labelOf, parseAmount } from "../format";
import { Link, navigate, ui, useLocation } from "../router";
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  DetailList,
  Field,
  Input,
  Loading,
  PageFrame,
  Select,
  cn,
  td,
  th,
} from "../ui";

// ----- list ----------------------------------------------------------------------------

interface FilterState {
  draft: Record<string, string>;
  setDraft: (key: string, value: string) => void;
  replace: (draft: Record<string, string>) => void;
}

// The filter form's draft, per page; Apply moves it into the URL.
const useIngredientFilters = create<FilterState>()((set) => ({
  draft: {},
  setDraft: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  replace: (draft) => set({ draft }),
}));

export function IngredientList() {
  const location = useLocation();
  const unit = location.params.get("unit") ?? "";
  const q = location.params.get("q") ?? "";
  const { draft, setDraft, replace } = useIngredientFilters();

  useEffect(() => {
    replace({ unit, q });
  }, [unit, q, replace]);

  const list = useIngredients({ unit, q });

  function apply(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    navigate(ui("/ingredients", { unit: draft.unit, q: draft.q?.trim() }));
  }

  function clear(): void {
    replace({});
    navigate(ui("/ingredients"));
  }

  return (
    <PageFrame
      title="Ingredients"
      actions={
        <Button data-testid="ingredients-new" onClick={() => navigate(ui("/ingredients/new"))}>
          New
        </Button>
      }
    >
      <form
        role="search"
        onSubmit={apply}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4 shadow-sm"
      >
        <div className="min-w-48 flex-1 space-y-1.5">
          <label htmlFor="ingredients-search" className="block text-sm font-medium">
            Search
          </label>
          <Input
            id="ingredients-search"
            data-testid="ingredients-search"
            type="search"
            placeholder="Part of a name"
            value={draft.q ?? ""}
            onChange={(event) => setDraft("q", event.target.value)}
          />
        </div>
        <div className="min-w-40 space-y-1.5">
          <label htmlFor="ingredients-filter-unit" className="block text-sm font-medium">
            Unit
          </label>
          <Select
            id="ingredients-filter-unit"
            data-testid="ingredients-filter-unit"
            value={draft.unit ?? ""}
            onChange={(event) => setDraft("unit", event.target.value)}
          >
            <option value="">Any</option>
            {UNITS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit">Apply</Button>
        <Button variant="outline" data-testid="ingredients-clear-filters" onClick={clear}>
          Clear
        </Button>
      </form>

      <div aria-busy={list.isPending ? "true" : undefined}>
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <Alert testId="ingredients-alert">{list.error.message}</Alert>
        ) : list.data.length === 0 ? (
          <div
            data-testid="ingredients-empty"
            className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground"
          >
            {unit || q ? "No ingredients match these filters." : "No ingredients yet."}
          </div>
        ) : (
          <DataTable testId="ingredients-table">
            <thead className="border-b border-border">
              <tr>
                <th className={th}>{labelOf("name")}</th>
                <th className={th}>{labelOf("unit")}</th>
                <th className={th}>{labelOf("costPerUnit")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`ingredients-row-${row.id}`}
                  className="border-t border-border transition-colors hover:bg-accent/60"
                >
                  <td className={td}>
                    <Link to={ui(`/ingredients/${row.id}`)} className="font-medium text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className={td}>{row.unit}</td>
                  <td className={td}>{String(row.costPerUnit)}</td>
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

export function IngredientDetail({ id }: { id: string }) {
  const query = useIngredient(id);
  const remove = useChange(() => request<void>("DELETE", `/ingredients/${encodeURIComponent(id)}`));
  const [confirming, setConfirming] = useState(false);

  if (query.isPending) {
    return (
      <PageFrame title="Ingredient">
        <Loading />
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Ingredient">
        <Alert testId="ingredients-alert">{query.error.message}</Alert>
      </PageFrame>
    );
  }

  const row = query.data;
  const message = remove.error?.message ?? null;

  function confirmDelete(): void {
    remove.mutate(undefined, {
      onSuccess: () => navigate(ui("/ingredients")),
      onError: () => setConfirming(false),
    });
  }

  return (
    <PageFrame
      title={row.name}
      actions={
        <>
          <Button variant="outline" data-testid="ingredients-edit" onClick={() => navigate(ui(`/ingredients/${row.id}/edit`))}>
            Edit
          </Button>
          <Button variant="destructive" data-testid="ingredients-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      {message ? <Alert testId="ingredients-alert">{message}</Alert> : null}
      <DetailList
        testId="ingredients-detail"
        rows={[
          ["Id", row.id],
          [labelOf("name"), row.name],
          [labelOf("unit"), row.unit],
          [labelOf("costPerUnit"), String(row.costPerUnit)],
        ]}
      />
      <ConfirmDialog
        open={confirming}
        title="Delete this ingredient?"
        message="It is removed for good. An ingredient used in a dish cannot be deleted."
        confirmTestId="ingredients-confirm-delete"
        busy={remove.isPending}
        onConfirm={confirmDelete}
        onCancel={() => setConfirming(false)}
      />
    </PageFrame>
  );
}

// ----- form ----------------------------------------------------------------------------

export function IngredientNew() {
  return (
    <PageFrame title="New ingredient">
      <IngredientForm mode="new" />
    </PageFrame>
  );
}

export function IngredientEdit({ id }: { id: string }) {
  const query = useIngredient(id);
  if (query.isPending) {
    return (
      <PageFrame title="Edit ingredient">
        <Loading />
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Edit ingredient">
        <Alert testId="ingredients-alert">{query.error.message}</Alert>
      </PageFrame>
    );
  }
  return (
    <PageFrame title="Edit ingredient">
      <IngredientForm key={query.data.id} mode="edit" initial={query.data} />
    </PageFrame>
  );
}

function IngredientForm({ mode, initial }: { mode: "new" | "edit"; initial?: Ingredient }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [unit, setUnit] = useState<string>(initial?.unit ?? "");
  const [cost, setCost] = useState(initial ? String(initial.costPerUnit) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useChange((input: { method: string; path: string; body: unknown }) =>
    request<Ingredient>(input.method, input.path, input.body),
  );

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Enter a name.";
    if (!(UNITS as readonly string[]).includes(unit)) next.unit = "Choose a unit.";
    const costValue = parseAmount(cost, 1000, 2);
    if (costValue === null) next.costPerUnit = "Enter an amount above 0 and at most 1000, in whole cents.";
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    const body = { name: name.trim(), unit: unit as Unit, costPerUnit: costValue };
    const path = mode === "new" ? "/ingredients" : `/ingredients/${encodeURIComponent(initial?.id ?? "")}`;
    save.mutate(
      { method: mode === "new" ? "POST" : "PATCH", path, body },
      {
        onSuccess: (row) => navigate(ui(`/ingredients/${row.id}`)),
        onError: (error) => setFormError(error.message),
      },
    );
  }

  const prefix = "ingredients-field";
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-5 rounded-lg border border-border bg-card p-6 shadow-sm">
      {formError ? <Alert testId="ingredients-form-error">{formError}</Alert> : null}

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

      <Field id={`${prefix}-unit`} label={labelOf("unit")} error={errors.unit}>
        <Select
          id={`${prefix}-unit`}
          data-testid={`${prefix}-unit`}
          value={unit}
          aria-invalid={errors.unit ? true : undefined}
          onChange={(event) => setUnit(event.target.value)}
        >
          <option value="" />
          {UNITS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      </Field>

      <Field id={`${prefix}-costPerUnit`} label={labelOf("costPerUnit")} error={errors.costPerUnit}>
        <Input
          id={`${prefix}-costPerUnit`}
          data-testid={`${prefix}-costPerUnit`}
          type="text"
          inputMode="decimal"
          value={cost}
          aria-invalid={errors.costPerUnit ? true : undefined}
          onChange={(event) => setCost(event.target.value)}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={() => navigate(ui("/ingredients"))}>
          Cancel
        </Button>
        <Button
          type="submit"
          data-testid="ingredients-submit"
          disabled={save.isPending}
          className={cn(save.isPending && "opacity-70")}
        >
          {mode === "new" ? "Create" : "Save"}
        </Button>
      </div>
    </form>
  );
}
