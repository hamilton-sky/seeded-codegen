import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create, useStore } from "zustand";
import { api, queryClient, text, type Row } from "./api.ts";
import { Link, navigate, useLocationString } from "./router.tsx";
import {
  LAPTOP_ACTIONS,
  PAGE_SIZE,
  fieldLabel,
  fieldOf,
  type ResourceDef,
  type ResourcePath,
  type FilterDef,
} from "./config.ts";

function invalidateAll(): void {
  void queryClient.invalidateQueries();
}

function usePeople() {
  return useQuery({ queryKey: ["people", "list", ""], queryFn: () => api<Row[]>("GET", "/people") });
}

function nameMap(rows: Row[] | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows ?? []) m.set(text(r.id), text(r.fullName));
  return m;
}

function Busy() {
  return (
    <div className="busy" aria-busy="true">
      <span className="skeleton" />
      <span className="skeleton" />
      <span className="skeleton" />
    </div>
  );
}

// ---------- filter drafts (zustand: UI state the server never sees) ----------

type DraftState = {
  draft: Record<string, string>;
  setDraft: (d: Record<string, string>) => void;
  setOne: (key: string, value: string) => void;
};

function makeDraftStore() {
  return create<DraftState>()((set) => ({
    draft: {},
    setDraft: (d) => set({ draft: d }),
    setOne: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
  }));
}

const draftStores: Record<ResourcePath, ReturnType<typeof makeDraftStore>> = {
  people: makeDraftStore(),
  laptops: makeDraftStore(),
  licences: makeDraftStore(),
};

function appliedFilters(def: ResourceDef, params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of def.filters) {
    const v = params.get(f.key);
    if (v) out[f.key] = v;
  }
  return out;
}

// ---------- list ----------

function FilterControl({
  f,
  value,
  onChange,
  people,
}: {
  f: FilterDef;
  value: string;
  onChange: (v: string) => void;
  people: Row[];
}) {
  let control;
  if (f.control === "select") {
    const options = f.ref === "people" ? people.map((p) => ({ v: text(p.id), t: text(p.fullName) })) : (f.options ?? []).map((o) => ({ v: o, t: o }));
    control = (
      <select id={f.testid} data-testid={f.testid} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.t}
          </option>
        ))}
      </select>
    );
  } else {
    control = (
      <input
        id={f.testid}
        data-testid={f.testid}
        type={f.control === "search" ? "search" : "text"}
        value={value}
        placeholder={f.control === "search" ? "serial or model" : "YYYY-MM-DD"}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <div className="field">
      <label htmlFor={f.testid}>{f.label}</label>
      {control}
    </div>
  );
}

export function ListPage({ def }: { def: ResourceDef }) {
  const loc = useLocationString();
  const params = new URL(loc, "http://ui.local").searchParams;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const applied = appliedFilters(def, params);
  const drafts = draftStores[def.path];
  const draft = useStore(drafts, (s) => s.draft);

  useEffect(() => {
    drafts.getState().setDraft(appliedFilters(def, new URL(loc, "http://ui.local").searchParams));
  }, [loc, def, drafts]);

  const sp = new URLSearchParams(applied);
  if (def.paged) {
    sp.set("limit", String(PAGE_SIZE));
    sp.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = sp.toString();
  const list = useQuery({
    queryKey: [def.path, "list", qs],
    queryFn: () => api<unknown>("GET", `/${def.path}${qs ? `?${qs}` : ""}`),
  });

  const people = usePeople();
  const names = nameMap(people.data);
  const peopleRows = people.data ?? [];

  let rows: Row[] = [];
  let total = 0;
  if (def.paged) {
    const p = list.data as { items?: Row[]; total?: number } | undefined;
    rows = p?.items ?? [];
    total = p?.total ?? 0;
  } else {
    rows = (list.data as Row[] | undefined) ?? [];
    total = rows.length;
  }

  const pageUrl = (n: number) => {
    const p = new URLSearchParams(applied);
    if (n > 1) p.set("page", String(n));
    const s = p.toString();
    return `/ui/${def.path}${s ? `?${s}` : ""}`;
  };

  const hasFilters = Object.keys(applied).length > 0;

  return (
    <section className="page">
      <div className="page-head">
        <h1>{def.path}</h1>
        <button type="button" data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
          New
        </button>
      </div>

      {def.filters.length > 0 && (
        <form
          role="search"
          className="filters"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            const out = new URLSearchParams();
            for (const f of def.filters) {
              const v = draft[f.key];
              if (v) out.set(f.key, v);
            }
            const s = out.toString();
            navigate(`/ui/${def.path}${s ? `?${s}` : ""}`);
          }}
        >
          {def.filters.map((f) => (
            <FilterControl
              key={f.key}
              f={f}
              value={draft[f.key] ?? ""}
              people={peopleRows}
              onChange={(v) => drafts.getState().setOne(f.key, v)}
            />
          ))}
          <button type="submit">Apply</button>
          <button
            type="button"
            data-testid={`${def.path}-clear-filters`}
            onClick={() => {
              drafts.getState().setDraft({});
              navigate(`/ui/${def.path}`);
            }}
          >
            Clear
          </button>
        </form>
      )}

      {list.isPending ? (
        <Busy />
      ) : list.error ? (
        <div role="alert" className="alert" data-testid={`${def.path}-alert`}>
          {list.error.message}
        </div>
      ) : rows.length === 0 ? (
        <p className="empty" data-testid={`${def.path}-empty`}>
          {hasFilters ? "No rows match these filters. Clear them to see everything." : `No ${def.path} yet.`}
        </p>
      ) : (
        <div className="table-wrap">
          <table data-testid={`${def.path}-table`}>
            <thead>
              <tr>
                {def.columns.map((c) => (
                  <th key={c} scope="col">
                    {fieldLabel(fieldOf(def, c))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = text(row.id);
                return (
                  <tr key={id} data-testid={`${def.path}-row-${id}`}>
                    {def.columns.map((c, i) => {
                      const f = fieldOf(def, c);
                      const value = f.kind === "ref" ? (names.get(text(row[c])) ?? "") : text(row[c]);
                      return (
                        <td key={c}>{i === 0 ? <Link to={`/ui/${def.path}/${id}`}>{value}</Link> : value}</td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {def.paged && (
        <nav className="pager" data-testid={`${def.path}-pagination`}>
          <button type="button" disabled={page <= 1} onClick={() => navigate(pageUrl(page - 1))}>
            Previous
          </button>
          <span className="pf-pagination-status">Page {page}</span>
          <button type="button" disabled={page * PAGE_SIZE >= total} onClick={() => navigate(pageUrl(page + 1))}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

// ---------- child tables ----------

function PersonLaptops({ personId }: { personId: string }) {
  const laptops = useQuery({
    queryKey: ["people", "laptops", personId],
    queryFn: () => api<Row[]>("GET", `/people/${personId}/laptops`),
  });
  return (
    <section className="child">
      <h2>Laptops</h2>
      {laptops.isPending ? (
        <Busy />
      ) : laptops.error ? (
        <p className="error">{laptops.error.message}</p>
      ) : (laptops.data ?? []).length === 0 ? (
        <p className="empty" data-testid="laptops-empty">
          No laptops.
        </p>
      ) : (
        <table data-testid="laptops-table">
          <thead>
            <tr>
              <th>Serial</th>
              <th>Model</th>
              <th>Warranty ends</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(laptops.data ?? []).map((l) => (
              <tr key={text(l.id)} data-testid={`laptops-row-${text(l.id)}`}>
                <td>
                  <Link to={`/ui/laptops/${text(l.id)}`}>{text(l.serial)}</Link>
                </td>
                <td>{text(l.model)}</td>
                <td>{text(l.warrantyEnds)}</td>
                <td>{text(l.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function LicenceSeats({ licenceId, people }: { licenceId: string; people: Row[] }) {
  const seats = useQuery({
    queryKey: ["licences", "seats", licenceId],
    queryFn: () => api<Row[]>("GET", `/licences/${licenceId}/licence-seats`),
  });
  const names = nameMap(people);
  const [personId, setPersonId] = useState("");
  const [error, setError] = useState("");

  const add = useMutation({
    mutationFn: () => api<Row>("POST", "/licence-seats", { licenceId, personId }),
    onSuccess: () => {
      setPersonId("");
      setError("");
      invalidateAll();
    },
    onError: (e) => setError(e.message),
  });
  const remove = useMutation({
    mutationFn: (seatId: string) => api<void>("DELETE", `/licence-seats/${seatId}`),
    onSuccess: () => {
      setError("");
      invalidateAll();
    },
    onError: (e) => setError(e.message),
  });

  return (
    <section className="child">
      <h2>Seats</h2>
      {seats.isPending ? (
        <Busy />
      ) : seats.error ? (
        <p className="error">{seats.error.message}</p>
      ) : (seats.data ?? []).length === 0 ? (
        <p className="empty" data-testid="licence-seats-empty">
          No seats in use.
        </p>
      ) : (
        <table data-testid="licence-seats-table">
          <thead>
            <tr>
              <th>Person</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(seats.data ?? []).map((s) => (
              <tr key={text(s.id)} data-testid={`licence-seats-row-${text(s.id)}`}>
                <td>{names.get(text(s.personId)) ?? text(s.personId)}</td>
                <td>
                  <button
                    type="button"
                    data-testid={`licence-seats-remove-${text(s.id)}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(text(s.id))}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!personId) {
            setError("choose a person");
            return;
          }
          add.mutate();
        }}
      >
        <label htmlFor="licence-seats-field-personId">Person</label>
        <select
          id="licence-seats-field-personId"
          data-testid="licence-seats-field-personId"
          value={personId}
          onChange={(e) => setPersonId(e.target.value)}
        >
          <option value="" />
          {people.map((p) => (
            <option key={text(p.id)} value={text(p.id)}>
              {text(p.fullName)}
            </option>
          ))}
        </select>
        <button type="submit" data-testid="licence-seats-submit" disabled={add.isPending}>
          Add seat
        </button>
      </form>
      {error && (
        <p role="alert" className="alert" data-testid="licence-seats-form-error">
          {error}
        </p>
      )}
    </section>
  );
}

// ---------- detail ----------

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const row = useQuery({
    queryKey: [def.path, "detail", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const people = usePeople();
  const names = nameMap(people.data);
  const dialog = useRef<HTMLDialogElement>(null);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: () => {
      dialog.current?.close();
      navigate(`/ui/${def.path}`);
      invalidateAll();
    },
    onError: () => dialog.current?.close(),
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${def.path}/${id}/${action}`),
    onSuccess: (updated) => {
      queryClient.setQueryData([def.path, "detail", id], updated);
      invalidateAll();
    },
  });

  if (row.isPending) return <Busy />;

  const failure = row.error ?? remove.error ?? act.error;
  const data = row.data;

  return (
    <section className="page">
      <h1>{def.singular}</h1>
      {failure && (
        <div role="alert" className="alert" data-testid={`${def.path}-alert`}>
          {failure.message}
        </div>
      )}
      {data && (
        <>
          <dl className="detail" data-testid={`${def.path}-detail`}>
            <dt>Id</dt>
            <dd>{id}</dd>
            {def.fields.map((f) => (
              <Fragment key={f.name}>
                <dt>{fieldLabel(f)}</dt>
                <dd>{f.kind === "ref" ? (names.get(text(data[f.name])) ?? "") : text(data[f.name])}</dd>
              </Fragment>
            ))}
          </dl>

          <div className="actions">
            <button type="button" data-testid={`${def.path}-edit`} onClick={() => navigate(`/ui/${def.path}/${id}/edit`)}>
              Edit
            </button>
            <button type="button" data-testid={`${def.path}-delete`} onClick={() => dialog.current?.showModal()}>
              Delete
            </button>
            {def.path === "laptops" &&
              LAPTOP_ACTIONS.map((a) => (
                <button
                  key={a.action}
                  type="button"
                  data-testid={`laptops-action-${a.action}`}
                  disabled={act.isPending}
                  onClick={() => act.mutate(a.action)}
                >
                  {a.label}
                </button>
              ))}
          </div>

          <dialog ref={dialog} className="confirm" aria-label={`Delete this ${def.singular}`}>
            <p>Delete this {def.singular}? This cannot be undone.</p>
            <div className="actions">
              <button
                type="button"
                data-testid={`${def.path}-confirm-delete`}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Delete
              </button>
              <button type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
            </div>
          </dialog>

          {def.path === "people" && <PersonLaptops personId={id} />}
          {def.path === "licences" && <LicenceSeats licenceId={id} people={people.data ?? []} />}
        </>
      )}
    </section>
  );
}

// ---------- form ----------

function payloadOf(def: ResourceDef, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of def.form) {
    const f = fieldOf(def, name);
    const raw = (values[name] ?? "").trim();
    if (f.kind === "number") out[name] = raw === "" ? raw : Number(raw);
    else if (f.optional && raw === "") out[name] = null;
    else out[name] = raw;
  }
  return out;
}

function FormBody({ def, id, initial }: { def: ResourceDef; id?: string; initial: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const people = usePeople();
  const peopleRows = people.data ?? [];

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (saved) => {
      invalidateAll();
      navigate(`/ui/${def.path}/${text(saved.id)}`);
    },
    onError: (e) => setFormError(e.message),
  });

  const setValue = (name: string, v: string) => setValues((s) => ({ ...s, [name]: v }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError("");
    const parsed = def.schema.safeParse(payloadOf(def, values));
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      let top = "";
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (def.form.includes(key)) {
          if (!errs[key]) errs[key] = issue.message;
        } else if (!top) {
          top = issue.message;
        }
      }
      setFieldErrors(errs);
      if (top) setFormError(top);
      return;
    }
    setFieldErrors({});
    save.mutate(parsed.data as Record<string, unknown>);
  };

  return (
    <form className="form" noValidate onSubmit={onSubmit}>
      <h1>
        {id ? "Edit" : "New"} {def.singular}
      </h1>
      {formError && (
        <div role="alert" className="alert" data-testid={`${def.path}-form-error`}>
          {formError}
        </div>
      )}
      {def.form.map((name) => {
        const f = fieldOf(def, name);
        const fid = `${def.path}-field-${name}`;
        const err = fieldErrors[name];
        const value = values[name] ?? "";
        let control;
        if (f.kind === "enum") {
          control = (
            <select
              id={fid}
              data-testid={fid}
              value={value}
              aria-invalid={err ? true : undefined}
              onChange={(e) => setValue(name, e.target.value)}
            >
              <option value="" />
              {(f.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          );
        } else if (f.kind === "ref") {
          control = (
            <select
              id={fid}
              data-testid={fid}
              value={value}
              aria-invalid={err ? true : undefined}
              onChange={(e) => setValue(name, e.target.value)}
            >
              <option value="" />
              {peopleRows.map((p) => (
                <option key={text(p.id)} value={text(p.id)}>
                  {text(p.fullName)}
                </option>
              ))}
            </select>
          );
        } else {
          control = (
            <input
              id={fid}
              data-testid={fid}
              type={f.kind === "email" ? "email" : "text"}
              value={value}
              aria-invalid={err ? true : undefined}
              onChange={(e) => setValue(name, e.target.value)}
            />
          );
        }
        return (
          <div className="field" key={name}>
            <label htmlFor={fid}>{fieldLabel(f)}</label>
            {control}
            {err && (
              <span id={`${fid}-error`} className="error" role="alert">
                {err}
              </span>
            )}
          </div>
        );
      })}
      <div className="actions">
        <button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
          {id ? "Save" : "Create"}
        </button>
        <Link to={id ? `/ui/${def.path}/${id}` : `/ui/${def.path}`}>Cancel</Link>
      </div>
    </form>
  );
}

function emptyValues(def: ResourceDef): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of def.form) out[name] = "";
  return out;
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const row = useQuery({
    queryKey: [def.path, "detail", id ?? ""],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: id !== undefined,
  });

  if (id === undefined) return <FormBody def={def} initial={emptyValues(def)} />;
  if (row.isPending) return <Busy />;
  if (row.error) {
    return (
      <div role="alert" className="alert" data-testid={`${def.path}-alert`}>
        {row.error.message}
      </div>
    );
  }
  if (!row.data) return null;
  const initial: Record<string, string> = {};
  for (const name of def.form) initial[name] = text(row.data[name]);
  return <FormBody key={id} def={def} id={id} initial={initial} />;
}
