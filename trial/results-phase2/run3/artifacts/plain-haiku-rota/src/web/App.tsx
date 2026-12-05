import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText } from "./api.ts";
import { useIdentity } from "./identity.ts";
import {
  labelOf,
  RESOURCES,
  show,
  toLocalInput,
  toWire,
  toZoned,
  type Resource,
  type Row,
} from "./resources.ts";

function currentLocation(): string {
  return window.location.pathname + window.location.search;
}

/** Moves to another page inside the app, without a full page load. */
export function go(to: string): void {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function Link(props: { to: string; children: ReactNode; testId?: string; className?: string }) {
  return (
    <a
      href={props.to}
      data-testid={props.testId}
      className={props.className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        go(props.to);
      }}
    >
      {props.children}
    </a>
  );
}

function Alert({ testId, message }: { testId: string; message: string }) {
  return (
    <div role="alert" className="alert" data-testid={testId}>
      {message}
    </div>
  );
}

function Loading() {
  return <div aria-busy="true" className="loading">Loading…</div>;
}

function toggleTheme(): void {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("panel-frame-theme", next);
}

export function App() {
  const [loc, setLoc] = useState(currentLocation);
  useEffect(() => {
    const onPop = () => setLoc(currentLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const url = new URL(loc, window.location.origin);
  const parts = url.pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean);
  const res = RESOURCES.find((r) => r.path === parts[0]);

  let page: ReactNode = <Home />;
  if (parts.length > 0 && !res) {
    page = <p data-testid="not-found">Not found.</p>;
  } else if (res && parts.length === 1) {
    page = <ListPage key={loc} res={res} params={url.searchParams} />;
  } else if (res && parts[1] === "new") {
    page = <FormPage key={loc} res={res} />;
  } else if (res && parts.length === 2) {
    page = <DetailPage key={loc} res={res} id={parts[1]} />;
  } else if (res && parts[2] === "edit") {
    page = <FormPage key={loc} res={res} id={parts[1]} />;
  } else if (res) {
    page = <p data-testid="not-found">Not found.</p>;
  }

  return (
    <div className="app">
      <Header />
      <main>{page}</main>
    </div>
  );
}

function Header() {
  return (
    <header className="topbar">
      <Link to="/ui/" className="brand">Food bank rota</Link>
      <nav aria-label="Main">
        <Link to="/ui/" testId="nav-home">Home</Link>
        {RESOURCES.map((r) => (
          <Link key={r.path} to={`/ui/${r.path}`} testId={`nav-${r.path}`}>
            {labelOf(r.path)}
          </Link>
        ))}
      </nav>
      <SignIn />
      <button type="button" className="ghost" data-testid="theme-toggle" onClick={toggleTheme}>
        Theme
      </button>
    </header>
  );
}

/** Sets who the UI acts as (the x-user-id and x-user-role headers). */
function SignIn() {
  const { userId, coordinator, set } = useIdentity();
  const [draft, setDraft] = useState(userId);
  const [asCoordinator, setAsCoordinator] = useState(coordinator);
  return (
    <form
      className="signin"
      aria-label="Signed in as"
      onSubmit={(e) => {
        e.preventDefault();
        set(draft.trim(), asCoordinator);
      }}
    >
      <label>
        Signed in as
        <input data-testid="identity-user" value={draft} onChange={(e) => setDraft(e.target.value)} />
      </label>
      <label className="inline">
        <input
          type="checkbox"
          data-testid="identity-coordinator"
          checked={asCoordinator}
          onChange={(e) => setAsCoordinator(e.target.checked)}
        />
        Coordinator
      </label>
      <button type="submit" data-testid="identity-save">Save</button>
    </form>
  );
}

function Home() {
  const data = useQuery({
    queryKey: ["home"],
    queryFn: async () => {
      const lists: Record<string, Row[]> = {};
      for (const r of RESOURCES) lists[r.path] = await api<Row[]>("GET", r.path);
      const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      const upcoming = await api<Row[]>("GET", `shifts?status=open&startsAt.gte=${encodeURIComponent(now)}`);
      return { lists, upcoming };
    },
  });

  if (data.isPending) return <Loading />;
  if (data.isError) return <Alert testId="home-alert" message={errorText(data.error)} />;
  const { lists, upcoming } = data.data;
  const needPeople = lists.shifts.filter((s) => s.status === "open" && Number(s.spotsLeft) > 0).length;

  return (
    <section>
      <h1>Dashboard</h1>
      <div className="cards" data-testid="home-counts">
        {RESOURCES.map((r) => (
          <div className="card" key={r.path}>
            <span>{labelOf(r.path)}</span>
            <strong data-testid={`home-count-${r.path}-value`}>{lists[r.path].length}</strong>
          </div>
        ))}
        <div className="card">
          <span>Shifts still needing people</span>
          <strong data-testid="home-state-shifts-needs-people">{needPeople}</strong>
        </div>
      </div>
      <h2>Next shifts</h2>
      <ul className="plain" data-testid="home-latest-shifts">
        {upcoming.slice(0, 5).map((s) => (
          <li key={String(s.id)}>
            <Link to={`/ui/shifts/${s.id}`}>{show(s.title)}</Link> · {show(s.startsAt)} · {show(s.spotsLeft)} spots left
          </li>
        ))}
        {upcoming.length === 0 && <li>No upcoming open shifts.</li>}
      </ul>
    </section>
  );
}

function ListPage({ res, params }: { res: Resource; params: URLSearchParams }) {
  const p = res.path;
  const qs = new URLSearchParams();
  for (const f of res.filters) {
    const v = params.get(f.param);
    if (v) qs.set(f.param, v);
  }
  const query = qs.toString();
  const hasFilters = query !== "";

  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      res.filters.map((f) => {
        const raw = params.get(f.param) ?? "";
        return [f.key, f.kind === "datetime" ? toLocalInput(raw) : raw];
      }),
    ),
  );

  const list = useQuery({
    queryKey: [p, "list", query],
    queryFn: () => api<Row[]>("GET", `${p}${query ? `?${query}` : ""}`),
  });

  function applyFilters(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const f of res.filters) {
      const raw = (draft[f.key] ?? "").trim();
      if (raw) next.set(f.param, f.kind === "datetime" ? toZoned(raw) : raw);
    }
    go(`/ui/${p}${next.toString() ? `?${next}` : ""}`);
  }

  return (
    <section>
      <div className="toolbar">
        <h1>{labelOf(p)}</h1>
        <Link to={`/ui/${p}/new`} testId={`${p}-new`} className="button">New</Link>
      </div>

      {res.filters.length > 0 && (
        <form role="search" className="filters" onSubmit={applyFilters}>
          {res.filters.map((f) => (
            <label key={f.key}>
              {f.label}
              {f.kind === "select" ? (
                <select
                  id={`${p}-filter-${f.key}`}
                  data-testid={`${p}-filter-${f.key}`}
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                >
                  <option value="">Any</option>
                  {f.options?.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              ) : (
                <input
                  id={`${p}-filter-${f.key}`}
                  data-testid={`${p}-filter-${f.key}`}
                  type={f.kind === "datetime" ? "datetime-local" : "text"}
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                />
              )}
            </label>
          ))}
          <button type="submit">Apply</button>
          <button type="button" data-testid={`${p}-clear-filters`} onClick={() => go(`/ui/${p}`)}>
            Clear
          </button>
        </form>
      )}

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <Alert testId={`${p}-alert`} message={errorText(list.error)} />
      ) : list.data.length === 0 ? (
        <p data-testid={`${p}-empty`}>
          {hasFilters ? "No rows match these filters." : "Nothing here yet."}
        </p>
      ) : (
        <table data-testid={`${p}-table`}>
          <thead>
            <tr>
              {res.columns.map((c) => (
                <th key={c}>{labelOf(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.data.map((row) => (
              <tr key={String(row.id)} data-testid={`${p}-row-${String(row.id)}`}>
                {res.columns.map((c, i) => (
                  <td key={c}>
                    {i === 0 ? <Link to={`/ui/${p}/${String(row.id)}`}>{show(row[c])}</Link> : show(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function DetailPage({ res, id }: { res: Resource; id: string }) {
  const p = res.path;
  const qc = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);

  const row = useQuery({
    queryKey: [p, "row", id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `${p}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [p] });
      qc.invalidateQueries({ queryKey: ["home"] });
      go(`/ui/${p}`);
    },
  });

  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `${p}/${id}/${name}`),
    onSuccess: (updated) => {
      qc.setQueryData([p, "row", id], updated);
      qc.invalidateQueries({ queryKey: [p] });
      qc.invalidateQueries({ queryKey: ["home"] });
    },
  });

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (confirming && !d.open) d.showModal();
    if (!confirming && d.open) d.close();
  }, [confirming]);

  if (row.isPending) return <Loading />;
  if (row.isError) return <Alert testId={`${p}-alert`} message={errorText(row.error)} />;

  const failure = remove.error ?? act.error;
  const r = row.data;
  const keys = Object.keys(r).filter((k) => k !== "id");

  return (
    <section>
      {failure && <Alert testId={`${p}-alert`} message={errorText(failure)} />}
      <h1>{res.singular}</h1>
      <dl data-testid={`${p}-detail`} className="detail">
        <dt>Id</dt>
        <dd>{show(r.id)}</dd>
        {keys.map((k) => (
          <div key={k} className="pair">
            <dt>{labelOf(k)}</dt>
            <dd>{show(r[k])}</dd>
          </div>
        ))}
      </dl>

      <div className="actions">
        {res.editable && <Link to={`/ui/${p}/${id}/edit`} testId={`${p}-edit`} className="button">Edit</Link>}
        {res.actions.map((a) => (
          <button
            key={a.name}
            type="button"
            data-testid={`${p}-action-${a.name}`}
            disabled={act.isPending}
            onClick={() => act.mutate(a.name)}
          >
            {a.label}
          </button>
        ))}
        {res.deletable && (
          <button type="button" className="danger" data-testid={`${p}-delete`} onClick={() => setConfirming(true)}>
            Delete
          </button>
        )}
      </div>

      <dialog ref={dialog} aria-label="Confirm delete" onClose={() => setConfirming(false)}>
        <p>Delete this {res.singular.toLowerCase()}? This cannot be undone.</p>
        <div className="actions">
          <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
          <button type="button" className="danger" data-testid={`${p}-confirm-delete`} onClick={() => remove.mutate()}>
            Delete
          </button>
        </div>
      </dialog>
    </section>
  );
}

function fieldText(kind: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  return kind === "datetime" ? toLocalInput(String(value)) : String(value);
}

function FormPage({ res, id }: { res: Resource; id?: string }) {
  const p = res.path;
  const qc = useQueryClient();
  const existing = useQuery({
    queryKey: [p, "row", id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
    enabled: id !== undefined,
  });

  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!existing.data) return;
    const row = existing.data;
    setValues(Object.fromEntries(res.fields.map((f) => [f.name, fieldText(f.kind, row[f.name])])));
  }, [existing.data, res.fields]);

  const save = useMutation({
    mutationFn: () => {
      const body = toWire(res, values);
      return id === undefined ? api<Row>("POST", p, body) : api<Row>("PATCH", `${p}/${id}`, body);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: [p] });
      qc.invalidateQueries({ queryKey: ["home"] });
      go(`/ui/${p}/${String(saved.id)}`);
    },
  });

  if (id !== undefined && existing.isPending) return <Loading />;
  if (id !== undefined && existing.isError) return <Alert testId={`${p}-alert`} message={errorText(existing.error)} />;

  return (
    <section>
      <h1>{id === undefined ? `New ${res.singular.toLowerCase()}` : `Edit ${res.singular.toLowerCase()}`}</h1>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error && <Alert testId={`${p}-form-error`} message={errorText(save.error)} />}
        {res.fields.map((f) => {
          const testId = `${p}-field-${f.name}`;
          const type = f.kind === "datetime" ? "datetime-local" : f.kind === "email" ? "email" : "text";
          return (
            <label key={f.name} className="field">
              <span>{labelOf(f.name, f.label)}</span>
              <input
                id={testId}
                data-testid={testId}
                type={type}
                value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            </label>
          );
        })}
        <div className="actions">
          <button type="submit" data-testid={`${p}-submit`} disabled={save.isPending}>
            {id === undefined ? "Create" : "Save"}
          </button>
          <Link to={id === undefined ? `/ui/${p}` : `/ui/${p}/${id}`}>Cancel</Link>
        </div>
      </form>
    </section>
  );
}
