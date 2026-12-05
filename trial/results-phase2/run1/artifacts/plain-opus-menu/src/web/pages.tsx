import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { api, ApiError, cn, labelOf, Link, navigate, queryClient, show, useLocation, type Row } from "./lib";
import { dishLines, SINGULAR_LABEL, type FieldDef, type RefPath, type ResourceDef } from "./resources";
import {
  useDishFilters,
  useDishForm,
  useDishLineFilters,
  useDishLineForm,
  useIngredientFilters,
  useIngredientForm,
} from "./stores";
import { Alert, Badge, Button, buttonVariants, Card, Input, Label, Page, Select, Skeleton, Table, Td, Th } from "./ui";

const FILTER_STORES = {
  ingredients: useIngredientFilters,
  dishes: useDishFilters,
  "dish-lines": useDishLineFilters,
};
const FORM_STORES = { ingredients: useIngredientForm, dishes: useDishForm, "dish-lines": useDishLineForm };

export function fieldLabel(f: FieldDef): string {
  return f.kind === "ref" && f.ref ? SINGULAR_LABEL[f.ref] : labelOf(f.name);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

function useRefNames(paths: RefPath[]) {
  const ing = useQuery({
    queryKey: ["list", "ingredients", ""],
    queryFn: () => api<Row[]>("GET", "/ingredients"),
    enabled: paths.includes("ingredients"),
  });
  const dish = useQuery({
    queryKey: ["list", "dishes", ""],
    queryFn: () => api<Row[]>("GET", "/dishes"),
    enabled: paths.includes("dishes"),
  });
  const rows: Record<RefPath, Row[] | undefined> = { ingredients: ing.data, dishes: dish.data };
  const loading = (paths.includes("ingredients") && ing.isPending) || (paths.includes("dishes") && dish.isPending);
  const name = (path: RefPath, id: unknown): string => {
    const r = rows[path]?.find((x) => x.id === id);
    return r ? String(r.name) : show(id);
  };
  return { rows, loading, name };
}

function refPathsOf(def: ResourceDef): RefPath[] {
  return def.fields.flatMap((f) => (f.kind === "ref" && f.ref ? [f.ref] : []));
}

function invalidateAll() {
  return queryClient.invalidateQueries();
}

/* ---------- Cells ---------- */

function Cell({ field, row, name }: { field: FieldDef; row: Row; name: (p: RefPath, id: unknown) => string }) {
  const v = row[field.name];
  if (field.kind === "ref" && field.ref) return <>{name(field.ref, v)}</>;
  if (field.name === "lowMargin") return <Badge tone={v ? "danger" : "success"}>{show(v)}</Badge>;
  if (field.name === "status") {
    const tone = v === "on-menu" ? "success" : v === "retired" ? "neutral" : "warning";
    return <Badge tone={tone}>{show(v)}</Badge>;
  }
  if (field.name === "margin")
    return <span className={cn("tabular-nums font-medium", row.lowMargin ? "text-danger" : "text-success")}>{show(v)}</span>;
  if (field.kind === "number") return <span className="tabular-nums">{show(v)}</span>;
  return <>{show(v)}</>;
}

function RowsTable({
  def,
  rows,
  fields,
  name,
}: {
  def: ResourceDef;
  rows: Row[];
  fields: FieldDef[];
  name: (p: RefPath, id: unknown) => string;
}) {
  return (
    <Table data-testid={`${def.path}-table`}>
      <thead>
        <tr>
          {fields.map((f) => (
            <Th key={f.name}>{fieldLabel(f)}</Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <motion.tr
            key={row.id}
            data-testid={`${def.path}-row-${row.id}`}
            initial={{ opacity: 0.3 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2, delay: Math.min(i, 10) * 0.015 }}
            className={cn("transition-colors hover:bg-accent/60", row.lowMargin === true && "bg-danger-surface/50")}
          >
            {fields.map((f, idx) => (
              <Td key={f.name}>
                {idx === 0 ? (
                  <Link
                    href={`/ui/${def.path}/${row.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {f.kind === "ref" && f.ref ? name(f.ref, row[f.name]) : show(row[f.name])}
                  </Link>
                ) : (
                  <Cell field={f} row={row} name={name} />
                )}
              </Td>
            ))}
          </motion.tr>
        ))}
      </tbody>
    </Table>
  );
}

/* ---------- List ---------- */

function filterKeys(def: ResourceDef): string[] {
  const keys = def.filters.flatMap((f) => (f.kind === "range" ? [f.minParam, f.maxParam] : [f.field]));
  return def.search ? [...keys, "q"] : keys;
}

export function ListPage({ def }: { def: ResourceDef }) {
  const { search, href } = useLocation();
  const keys = filterKeys(def);
  const applied: Record<string, string> = {};
  for (const k of keys) {
    const v = search.get(k);
    if (v) applied[k] = v;
  }
  const qs = new URLSearchParams(applied).toString();
  const store = FILTER_STORES[def.path];
  const drafts = store((s) => s.values);
  const setDraft = store((s) => s.set);
  const resetDrafts = store((s) => s.reset);

  useEffect(() => {
    resetDrafts(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [href]);

  const list = useQuery({
    queryKey: ["list", def.path, qs],
    queryFn: () => api<Row[]>("GET", `/${def.path}${qs ? `?${qs}` : ""}`),
  });
  const refs = useRefNames(refPathsOf(def));
  const filtered = Object.keys(applied).length > 0;

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const k of keys) {
      const v = (drafts[k] ?? "").trim();
      if (v) next.set(k, v);
    }
    const s = next.toString();
    navigate(`/ui/${def.path}${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    resetDrafts({});
    navigate(`/ui/${def.path}`);
  };

  const textFilter = (id: string, label: string, key: string, extra?: { list?: string; placeholder?: string }) => (
    <div className="flex min-w-36 flex-1 flex-col gap-1.5" key={id}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        data-testid={id}
        type="text"
        value={drafts[key] ?? ""}
        onChange={(e) => setDraft(key, e.target.value)}
        {...extra}
      />
    </div>
  );

  return (
    <Page
      title={def.title}
      subtitle={def.blurb}
      actions={
        <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
          New
        </Button>
      }
    >
      <Card className="p-4">
        <form
          onSubmit={apply}
          role={def.search ? "search" : undefined}
          aria-label={`Filter ${def.title.toLowerCase()}`}
          className="flex flex-wrap items-end gap-3"
        >
          {def.search
            ? (
                <div className="flex min-w-48 flex-[2] flex-col gap-1.5">
                  <Label htmlFor={`${def.path}-search`}>Search</Label>
                  <Input
                    id={`${def.path}-search`}
                    data-testid={`${def.path}-search`}
                    type="search"
                    placeholder="A word in the name"
                    value={drafts.q ?? ""}
                    onChange={(e) => setDraft("q", e.target.value)}
                  />
                </div>
              )
            : null}
          {def.filters.map((f) => {
            const base = `${def.path}-filter-${f.field}`;
            const label = f.field.endsWith("Id") ? SINGULAR_LABEL[f.field === "dishId" ? "dishes" : "ingredients"] : labelOf(f.field);
            if (f.kind === "bool")
              return (
                <div className="flex min-w-32 flex-col gap-1.5" key={base}>
                  <Label htmlFor={base}>{label}</Label>
                  <Select
                    id={base}
                    data-testid={base}
                    value={drafts[f.field] ?? ""}
                    onChange={(e) => setDraft(f.field, e.target.value)}
                  >
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                </div>
              );
            if (f.kind === "range")
              return (
                <div className="flex flex-1 gap-2" key={base}>
                  {textFilter(`${base}-min`, `${label} from`, f.minParam)}
                  {textFilter(`${base}-max`, `${label} to`, f.maxParam)}
                </div>
              );
            if (f.kind === "enum")
              return (
                <div key={base} className="contents">
                  {textFilter(base, label, f.field, { list: `${base}-options`, placeholder: f.options.join(", ") })}
                  <datalist id={`${base}-options`}>
                    {f.options.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                </div>
              );
            return textFilter(base, label, f.field);
          })}
          <div className="flex gap-2">
            <Button type="submit">Apply</Button>
            <Button type="button" variant="outline" data-testid={`${def.path}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </div>
        </form>
        {def.path === "dishes" ? (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <Link
              href="/ui/dishes?lowMargin=true"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "text-danger")}
            >
              Below the 65% floor
            </Link>
            <Link href="/ui/dishes?status=on-menu" className={buttonVariants({ variant: "outline", size: "sm" })}>
              On the menu
            </Link>
          </div>
        ) : null}
      </Card>

      {list.isPending || refs.loading ? (
        <Skeleton />
      ) : list.isError ? (
        <Alert data-testid={`${def.path}-alert`}>{errorText(list.error)}</Alert>
      ) : list.data.length === 0 ? (
        <Card data-testid={`${def.path}-empty`} className="flex flex-col items-center gap-3 p-10 text-center">
          {filtered ? (
            <>
              <p className="font-serif text-lg">No {def.title.toLowerCase()} match these filters.</p>
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <p className="font-serif text-lg">No {def.title.toLowerCase()} yet.</p>
              <Button onClick={() => navigate(`/ui/${def.path}/new`)}>Add the first {def.singular}</Button>
            </>
          )}
        </Card>
      ) : (
        <RowsTable def={def} rows={list.data} fields={def.fields} name={refs.name} />
      )}
    </Page>
  );
}

/* ---------- Form ---------- */

function validate(f: FieldDef, raw: string): string | null {
  const v = raw.trim();
  const label = fieldLabel(f);
  if (!v) return `${label} is required`;
  if (f.kind === "enum" && f.options && !f.options.includes(v)) return `${label} must be one of ${f.options.join(", ")}`;
  if (f.kind === "number") {
    if (!/^\d+(\.\d+)?$/.test(v) && !/^-\d+(\.\d+)?$/.test(v)) return `${label} must be a number`;
    const n = Number(v);
    if (!(n > 0)) return `${label} must be more than 0`;
    if (f.max !== undefined && n > f.max) return `${label} must be at most ${f.max}`;
    const decimals = v.includes(".") ? v.split(".")[1].replace(/0+$/, "").length : 0;
    if (f.places !== undefined && decimals > f.places) return `${label} must have at most ${f.places} decimals`;
  }
  return null;
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const { search } = useLocation();
  const store = FORM_STORES[def.path];
  const values = store((s) => s.values);
  const errors = store((s) => s.errors);
  const setValue = store((s) => s.set);
  const reset = store((s) => s.reset);
  const setErrors = store((s) => s.setErrors);
  const [formError, setFormError] = useState<string | null>(null);
  const fields = def.fields.filter((f) => f.form);
  const refs = useRefNames(refPathsOf(def));

  const row = useQuery({
    queryKey: ["row", def.path, id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: Boolean(id),
  });

  const ready = !id || row.isSuccess;
  useEffect(() => {
    if (id) {
      if (row.data) reset(Object.fromEntries(fields.map((f) => [f.name, show(row.data[f.name])])));
    } else {
      reset(Object.fromEntries(fields.map((f) => [f.name, search.get(f.name) ?? ""])));
    }
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, row.data]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["row", def.path, saved.id], saved);
      await invalidateAll();
      navigate(`/ui/${def.path}/${saved.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    for (const f of fields) {
      const msg = validate(f, values[f.name] ?? "");
      if (msg) errs[f.name] = msg;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      const v = (values[f.name] ?? "").trim();
      body[f.name] = f.kind === "number" ? Number(v) : v;
    }
    save.mutate(body);
  };

  const title = id ? `Edit ${def.singular}` : `New ${def.singular}`;
  return (
    <Page title={title}>
      {id && row.isError ? (
        <Alert data-testid={`${def.path}-alert`}>{errorText(row.error)}</Alert>
      ) : !ready ? (
        <Skeleton rows={3} />
      ) : (
        <Card className="max-w-xl p-6">
          <form onSubmit={submit} noValidate className="space-y-5">
            {fields.map((f) => {
              const cid = `${def.path}-field-${f.name}`;
              const err = errors[f.name];
              const common = {
                id: cid,
                "data-testid": cid,
                "aria-invalid": err ? ("true" as const) : undefined,
                "aria-describedby": err ? `${cid}-error` : undefined,
                value: values[f.name] ?? "",
              };
              let control: ReactNode;
              if (f.kind === "enum" && f.options) {
                control = (
                  <Select {...common} onChange={(e) => setValue(f.name, e.target.value)}>
                    <option value=""></option>
                    {f.options.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </Select>
                );
              } else if (f.kind === "ref" && f.ref) {
                control = (
                  <Select {...common} onChange={(e) => setValue(f.name, e.target.value)}>
                    <option value=""></option>
                    {(refs.rows[f.ref] ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {String(r.name)}
                      </option>
                    ))}
                  </Select>
                );
              } else {
                control = (
                  <Input
                    {...common}
                    type="text"
                    inputMode={f.kind === "number" ? "decimal" : undefined}
                    autoComplete="off"
                    onChange={(e) => setValue(f.name, e.target.value)}
                  />
                );
              }
              return (
                <div key={f.name} className="flex flex-col gap-1.5">
                  <Label htmlFor={cid}>{fieldLabel(f)}</Label>
                  {control}
                  {f.kind === "number" && f.places !== undefined ? (
                    <p className="text-xs text-muted-foreground">
                      More than 0, at most {f.max}, up to {f.places} decimals
                      {f.name === "costPerUnit" || f.name === "price" ? " (euros)" : ""}.
                    </p>
                  ) : null}
                  {err ? (
                    <p id={`${cid}-error`} className="text-sm text-danger">
                      {err}
                    </p>
                  ) : null}
                </div>
              );
            })}
            <AnimatePresence>
              {formError ? (
                <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Alert data-testid={`${def.path}-form-error`}>{formError}</Alert>
                </motion.div>
              ) : null}
            </AnimatePresence>
            <div className="flex gap-2">
              <Button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {id ? "Save" : "Create"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => navigate(id ? `/ui/${def.path}/${id}` : `/ui/${def.path}`)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
    </Page>
  );
}

/* ---------- Detail ---------- */

const DISH_ACTIONS = [
  { action: "publish", label: "Publish", hint: "Put on the menu" },
  { action: "retire", label: "Retire", hint: "Take off the menu for good" },
  { action: "rework", label: "Rework", hint: "Back to draft" },
];

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const refs = useRefNames(refPathsOf(def));
  const row = useQuery({
    queryKey: ["row", def.path, id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });

  useEffect(() => setAlert(null), [id]);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: async () => {
      dialogRef.current?.close();
      queryClient.removeQueries({ queryKey: ["row", def.path, id] });
      await invalidateAll();
      navigate(`/ui/${def.path}`);
    },
    onError: (e) => {
      dialogRef.current?.close();
      setAlert(errorText(e));
    },
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${def.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["row", def.path, id], saved);
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === "list" });
    },
    onError: (e) => setAlert(errorText(e)),
  });

  if (row.isPending || refs.loading)
    return (
      <Page title={def.title}>
        <Skeleton rows={5} />
      </Page>
    );
  if (row.isError)
    return (
      <Page title={def.title}>
        <Alert data-testid={`${def.path}-alert`}>{errorText(row.error)}</Alert>
        <Link href={`/ui/${def.path}`} className={buttonVariants({ variant: "outline" })}>
          Back to {def.title.toLowerCase()}
        </Link>
      </Page>
    );

  const data = row.data;
  const title = def.path === "dish-lines" ? `${refs.name("ingredients", data.ingredientId)} in ${refs.name("dishes", data.dishId)}` : def.display(data);

  return (
    <Page
      title={title}
      subtitle={
        <Link href={`/ui/${def.path}`} className="hover:underline">
          ← {def.title}
        </Link>
      }
      actions={
        <>
          <Button variant="outline" data-testid={`${def.path}-edit`} onClick={() => navigate(`/ui/${def.path}/${id}/edit`)}>
            Edit
          </Button>
          <Button
            variant="danger"
            data-testid={`${def.path}-delete`}
            onClick={() => {
              setAlert(null);
              dialogRef.current?.showModal();
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <AnimatePresence>
        {alert ? (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Alert data-testid={`${def.path}-alert`}>{alert}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {def.path === "dishes" ? (
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <span className="text-sm text-muted-foreground">Menu status</span>
          <Badge tone={data.status === "on-menu" ? "success" : data.status === "retired" ? "neutral" : "warning"}>
            {show(data.status)}
          </Badge>
          {data.lowMargin ? <Badge tone="danger">Below the 65% floor</Badge> : null}
          <div className="ml-auto flex flex-wrap gap-2">
            {DISH_ACTIONS.map((a) => (
              <Button
                key={a.action}
                size="sm"
                variant={a.action === "publish" ? "default" : "outline"}
                title={a.hint}
                data-testid={`${def.path}-action-${a.action}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.action)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="p-6">
        <dl data-testid={`${def.path}-detail`} className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 text-sm">
          <dt className="text-muted-foreground">Id</dt>
          <dd className="font-mono text-xs leading-5 break-all">{data.id}</dd>
          {def.fields.map((f) => (
            <DetailPair key={f.name} label={fieldLabel(f)}>
              {f.kind === "ref" && f.ref ? (
                <Link href={`/ui/${f.ref}/${String(data[f.name])}`} className="text-primary hover:underline">
                  {refs.name(f.ref, data[f.name])}
                </Link>
              ) : (
                <Cell field={f} row={data} name={refs.name} />
              )}
            </DetailPair>
          ))}
        </dl>
      </Card>

      {def.path === "dishes" ? <RecipeLines dish={data} /> : null}

      <dialog
        ref={dialogRef}
        className="m-auto w-[min(28rem,90vw)] rounded-xl border border-border bg-card p-6 text-foreground shadow-paper"
      >
        <h2 className="font-serif text-xl font-semibold">Delete this {def.singular}?</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {def.path === "dishes" ? "Its recipe is deleted with it. " : ""}This can't be undone.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={() => dialogRef.current?.close()}>
            Cancel
          </Button>
          <Button
            variant="danger"
            data-testid={`${def.path}-confirm-delete`}
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </Button>
        </div>
      </dialog>
    </Page>
  );
}

function DetailPair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function RecipeLines({ dish }: { dish: Row }) {
  const lines = useQuery({
    queryKey: ["lines-of", dish.id],
    queryFn: () => api<Row[]>("GET", `/dishes/${dish.id}/dish-lines`),
  });
  const refs = useRefNames(["ingredients"]);
  const fields = dishLines.fields.filter((f) => f.name !== "dishId");
  const locked = dish.status === "on-menu";
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-serif text-xl font-semibold">Recipe</h2>
          <p className="text-sm text-muted-foreground">
            {locked
              ? "This dish is on the menu: take it back to draft to change its recipe."
              : "Costs follow ingredient prices straight away."}
          </p>
        </div>
        {!locked ? (
          <Link href={`/ui/dish-lines/new?dishId=${dish.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Add a line
          </Link>
        ) : null}
      </div>
      {lines.isPending || refs.loading ? (
        <Skeleton rows={2} />
      ) : lines.isError ? (
        <Alert>{errorText(lines.error)}</Alert>
      ) : lines.data.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">No recipe lines yet.</Card>
      ) : (
        <>
          <RowsTable def={dishLines} rows={lines.data} fields={fields} name={refs.name} />
          <p className="text-right text-sm">
            Cost <span className="font-semibold tabular-nums">{show(dish.cost)}</span> · Price{" "}
            <span className="font-semibold tabular-nums">{show(dish.price)}</span> · Margin{" "}
            <span className={cn("font-semibold tabular-nums", dish.lowMargin ? "text-danger" : "text-success")}>
              {show(dish.margin)}%
            </span>
          </p>
        </>
      )}
    </section>
  );
}

export function NotFound() {
  return (
    <Page title="Not found">
      <p className="text-muted-foreground">There is no page here.</p>
    </Page>
  );
}

export { ApiError };
