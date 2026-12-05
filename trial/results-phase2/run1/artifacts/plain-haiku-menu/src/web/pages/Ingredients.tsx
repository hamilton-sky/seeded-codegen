import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, navigate, useLocation } from "../lib/router";
import { api, ApiError, withQuery, type Ingredient, type Unit } from "../lib/api";
import { emptyIngredientFilters, useIngredientFilters } from "../lib/stores";
import { parseDecimal } from "../lib/utils";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Loading,
  PageHeader,
  Select,
  Card,
} from "../components/ui";

const UNITS: Unit[] = ["kg", "l", "each"];

export function IngredientList() {
  const { search } = useLocation();
  const qs = search.toString();
  const draft = useIngredientFilters((state) => state.draft);
  const setDraft = useIngredientFilters((state) => state.setDraft);
  const replaceDraft = useIngredientFilters((state) => state.replaceDraft);

  // The URL is the source of truth; the form shows it until the user edits it.
  useEffect(() => {
    replaceDraft({ unit: search.get("unit") ?? "", q: search.get("q") ?? "" });
  }, [qs]);

  const list = useQuery({
    queryKey: ["ingredients", qs],
    queryFn: () => api<Ingredient[]>("GET", qs === "" ? "/ingredients" : `/ingredients?${qs}`),
  });

  const filtered = search.has("unit") || search.has("q");

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(withQuery("/ui/ingredients", { unit: draft.unit, q: draft.q.trim() }));
  };

  const clear = () => {
    replaceDraft(emptyIngredientFilters);
    navigate("/ui/ingredients");
  };

  return (
    <section>
      <PageHeader
        title="Ingredients"
        action={
          <Button data-testid="ingredients-new" onClick={() => navigate("/ui/ingredients/new")}>
            New
          </Button>
        }
      />

      <form role="search" onSubmit={apply} className="mb-6 flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field id="ingredients-filter-unit" label="Unit">
            <Select
              id="ingredients-filter-unit"
              data-testid="ingredients-filter-unit"
              value={draft.unit}
              onChange={(e) => setDraft({ unit: e.target.value })}
            >
              <option value="">Any</option>
              {UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="min-w-56 flex-1">
          <Field id="ingredients-search" label="Search">
            <Input
              id="ingredients-search"
              data-testid="ingredients-search"
              type="search"
              placeholder="Name contains…"
              value={draft.q}
              onChange={(e) => setDraft({ q: e.target.value })}
            />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">
            Apply
          </Button>
          <Button variant="ghost" data-testid="ingredients-clear-filters" onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <Alert data-testid="ingredients-alert">{list.error.message}</Alert>
      ) : list.data.length === 0 ? (
        <Card data-testid="ingredients-empty" className="p-8 text-center text-sm text-muted">
          {filtered ? "No ingredients match these filters." : "No ingredients yet."}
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
          <table data-testid="ingredients-table" className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Unit</th>
                <th className="px-4 py-3 font-medium">Cost per unit</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`ingredients-row-${row.id}`}
                  className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted-surface/60"
                >
                  <td className="px-4 py-3">
                    <Link to={`/ui/ingredients/${row.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{row.unit}</td>
                  <td className="px-4 py-3">{row.costPerUnit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}

export function IngredientDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ingredient = useQuery({
    queryKey: ["ingredient", id],
    queryFn: () => api<Ingredient>("GET", `/ingredients/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/ingredients/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      navigate("/ui/ingredients");
    },
    onError: () => setConfirmOpen(false),
  });

  if (ingredient.isPending) return <Loading />;
  if (ingredient.isError) return <Alert data-testid="ingredients-alert">{ingredient.error.message}</Alert>;

  const row = ingredient.data;
  return (
    <section>
      <PageHeader
        title={row.name}
        action={
          <div className="flex gap-2">
            <Button variant="outline" data-testid="ingredients-edit" onClick={() => navigate(`/ui/ingredients/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="ingredients-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {remove.isError ? <Alert data-testid="ingredients-alert" className="mb-4">{remove.error.message}</Alert> : null}
      <Card className="p-6">
        <dl data-testid="ingredients-detail" className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-xs">{row.id}</dd>
          <dt className="text-muted">Name</dt>
          <dd>{row.name}</dd>
          <dt className="text-muted">Unit</dt>
          <dd>{row.unit}</dd>
          <dt className="text-muted">Cost per unit</dt>
          <dd>{row.costPerUnit}</dd>
        </dl>
      </Card>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete this ingredient?"
        message="It can't be deleted while a dish uses it."
        confirmLabel="Delete"
        confirmTestId="ingredients-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmOpen(false)}
      />
    </section>
  );
}

export function IngredientEdit({ id }: { id: string }) {
  const ingredient = useQuery({
    queryKey: ["ingredient", id],
    queryFn: () => api<Ingredient>("GET", `/ingredients/${id}`),
  });
  if (ingredient.isPending) return <Loading />;
  if (ingredient.isError) return <Alert data-testid="ingredients-alert">{ingredient.error.message}</Alert>;
  return <IngredientForm current={ingredient.data} />;
}

export function IngredientForm({ current }: { current?: Ingredient }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(current?.name ?? "");
  const [unit, setUnit] = useState<string>(current?.unit ?? "");
  const [cost, setCost] = useState(current ? String(current.costPerUnit) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: { name: string; unit: Unit; costPerUnit: number }) =>
      current
        ? api<Ingredient>("PATCH", `/ingredients/${current.id}`, body)
        : api<Ingredient>("POST", "/ingredients", body),
    onSuccess: (row) => {
      void queryClient.invalidateQueries();
      navigate(`/ui/ingredients/${row.id}`);
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim() === "") next.name = "Enter a name";
    if (unit === "") next.unit = "Choose a unit";
    const value = parseDecimal(cost, 2);
    if (value === null) next.costPerUnit = "Enter euros with at most 2 decimals, such as 3.45";
    else if (value <= 0 || value > 1000) next.costPerUnit = "Must be more than 0 and at most 1000";
    setErrors(next);
    if (value === null || Object.keys(next).length > 0) return;
    save.mutate({ name: name.trim(), unit: unit as Unit, costPerUnit: value });
  };

  const serverError = save.error instanceof ApiError ? save.error.message : null;

  return (
    <section>
      <PageHeader title={current ? `Edit ${current.name}` : "New ingredient"} />
      <Card className="max-w-xl p-6">
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          {serverError ? <Alert data-testid="ingredients-form-error">{serverError}</Alert> : null}
          <Field id="ingredients-field-name" label="Name" error={errors.name}>
            <Input
              id="ingredients-field-name"
              data-testid="ingredients-field-name"
              value={name}
              aria-invalid={errors.name ? true : undefined}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field id="ingredients-field-unit" label="Unit" error={errors.unit}>
            <Select
              id="ingredients-field-unit"
              data-testid="ingredients-field-unit"
              value={unit}
              aria-invalid={errors.unit ? true : undefined}
              onChange={(e) => setUnit(e.target.value)}
            >
              <option value=""></option>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ingredients-field-costPerUnit" label="Cost per unit" error={errors.costPerUnit}>
            <Input
              id="ingredients-field-costPerUnit"
              data-testid="ingredients-field-costPerUnit"
              inputMode="decimal"
              value={cost}
              aria-invalid={errors.costPerUnit ? true : undefined}
              onChange={(e) => setCost(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="ingredients-submit" disabled={save.isPending}>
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
