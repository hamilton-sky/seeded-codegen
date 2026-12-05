import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errMsg } from "./api";
import { navigate, linkClick } from "./router";
import { draftStore } from "./store";
import {
  RESOURCES,
  cellText,
  filterControls,
  fieldLabel,
  fromRow,
  toPayload,
  type ChildDef,
  type FieldDef,
  type RefMaps,
  type ResourceDef,
  type Row,
} from "./resources";

const PAGE_SIZE = 20;

// The people and licences the reference controls and cells name.
function useRefData() {
  const people = useQuery({ queryKey: ["all", "people"], queryFn: () => api<Row[]>("GET", "/people") });
  const licences = useQuery({ queryKey: ["all", "licences"], queryFn: () => api<Row[]>("GET", "/licences") });
  const lists: Record<string, Row[]> = { people: people.data ?? [], licences: licences.data ?? [] };
  const maps: RefMaps = {};
  for (const [path, rows] of Object.entries(lists)) {
    const display = RESOURCES.find((r) => r.path === path)?.display ?? "id";
    maps[path] = new Map(rows.map((r): [string, string] => [r.id, String(r[display] ?? r.id)]));
  }
  return { lists, maps };
}

function Skeleton() {
  return <div aria-busy="true" className="skeleton" />;
}

function Alert({ testid, message }: { testid: string; message: string }) {
  return (
    <div role="alert" data-testid={testid} className="alert">
      {message}
    </div>
  );
}

function RowsTable({ path, fields, rows, refs }: { path: string; fields: FieldDef[]; rows: Row[]; refs: RefMaps }) {
  return (
    <div className="table-wrap">
      <table data-testid={`${path}-table`} className="table">
        <thead>
          <tr>
            {fields.map((f) => (
              <th key={f.name} scope="col">
                {fieldLabel(f)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`${path}-row-${r.id}`}>
              {fields.map((f, i) => {
                const text = cellText(f, r[f.name], refs);
                const href = `/ui/${path}/${r.id}`;
                return (
                  <td key={f.name}>
                    {i === 0 ? (
                      <a href={href} onClick={(e) => linkClick(e, href)}>
                        {text}
                      </a>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ListPage({ res, search }: { res: ResourceDef; search: string }) {
  const p = res.path;
  const sp = new URLSearchParams(search);
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const controls = filterControls(res);

  const applied: Record<string, string> = {};
  for (const c of controls) {
    const v = sp.get(c.key);
    if (v) applied[c.key] = v;
  }
  const qs = new URLSearchParams();
  for (const c of controls) if (applied[c.key]) qs.set(c.param, applied[c.key]);
  if (res.paged) {
    qs.set("limit", String(PAGE_SIZE));
    qs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const hasFilters = Object.keys(applied).length > 0;

  const query = useQuery({
    queryKey: [p, "list", qs.toString()],
    queryFn: () => api<any>("GET", `/${p}?${qs.toString()}`),
  });
  const rows: Row[] = res.paged ? (query.data?.items ?? []) : (query.data ?? []);
  const total: number = res.paged ? (query.data?.total ?? 0) : rows.length;
  const { maps } = useRefData();

  const store = draftStore(p);
  const draft = store((s) => s.values);
  const setDraft = store((s) => s.set);
  const replaceDraft = store((s) => s.replace);
  useEffect(() => {
    replaceDraft(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function apply(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const c of controls) {
      const v = (draft[c.key] ?? "").trim();
      if (v) next.set(c.key, v);
    }
    const q = next.toString();
    navigate(`/ui/${p}${q ? `?${q}` : ""}`);
  }

  function clear() {
    replaceDraft({});
    navigate(`/ui/${p}`);
  }

  function goPage(n: number) {
    const next = new URLSearchParams(search);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    const q = next.toString();
    navigate(`/ui/${p}${q ? `?${q}` : ""}`);
  }

  return (
    <section className="panel">
      <div className="toolbar">
        <h1>{res.title}</h1>
        <button type="button" data-testid={`${p}-new`} onClick={() => navigate(`/ui/${p}/new`)}>
          New
        </button>
      </div>

      {controls.length > 0 && (
        <form role="search" className="filters" onSubmit={apply}>
          {controls.map((c) => (
            <div className="field" key={c.key}>
              <label htmlFor={c.testid}>{c.label}</label>
              <input
                id={c.testid}
                data-testid={c.testid}
                type={c.type}
                value={draft[c.key] ?? ""}
                onChange={(e) => setDraft(c.key, e.target.value)}
              />
            </div>
          ))}
          <div className="actions">
            <button type="submit">Apply</button>
            <button type="button" data-testid={`${p}-clear-filters`} onClick={clear}>
              Clear
            </button>
          </div>
        </form>
      )}

      {query.isPending ? (
        <Skeleton />
      ) : query.isError ? (
        <Alert testid={`${p}-alert`} message={errMsg(query.error)} />
      ) : rows.length === 0 ? (
        <div data-testid={`${p}-empty`} className="empty">
          {hasFilters ? "No rows match these filters. " : "No rows yet. "}
          {hasFilters && (
            <button type="button" onClick={clear}>
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <RowsTable path={p} fields={res.fields} rows={rows} refs={maps} />
      )}

      {res.paged && !query.isPending && !query.isError && (
        <nav data-testid={`${p}-pagination`} className="pager">
          <button type="button" disabled={page <= 1} onClick={() => goPage(page - 1)}>
            Previous
          </button>
          <span className="pf-pagination-status">Page {page}</span>
          <button type="button" disabled={page * PAGE_SIZE >= total} onClick={() => goPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

function FieldControl({
  res,
  field,
  value,
  error,
  lists,
  onChange,
}: {
  res: ResourceDef;
  field: FieldDef;
  value: string;
  error?: string;
  lists: Record<string, Row[]>;
  onChange: (v: string) => void;
}) {
  const id = `${res.path}-field-${field.name}`;
  const common = { id, "data-testid": id, "aria-invalid": error ? true : undefined };
  let control: ReactNode;
  if (field.kind === "enum") {
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (field.kind === "ref") {
    const target = RESOURCES.find((r) => r.path === field.ref);
    const display = target?.display ?? "id";
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {(lists[field.ref ?? ""] ?? []).map((r) => (
          <option key={r.id} value={r.id}>
            {String(r[display] ?? r.id)}
          </option>
        ))}
      </select>
    );
  } else {
    const type = field.kind === "email" ? "email" : field.kind === "date" ? "date" : "text";
    control = (
      <input
        {...common}
        type={type}
        inputMode={field.kind === "int" ? "numeric" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{fieldLabel(field)}</label>
      {control}
      {error && (
        <div id={`${id}-error`} className="field-error">
          {error}
        </div>
      )}
    </div>
  );
}

export function FormPage({ res, id }: { res: ResourceDef; id: string | null }) {
  const p = res.path;
  const qc = useQueryClient();
  const { lists } = useRefData();
  const existing = useQuery({
    queryKey: [p, "one", id],
    queryFn: () => api<Row>("GET", `/${p}/${id}`),
    enabled: id !== null,
  });
  const [values, setValues] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(id === null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (existing.data && !loaded) {
      setValues(fromRow(res, existing.data));
      setLoaded(true);
    }
  }, [existing.data, loaded, res]);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      id === null ? api<Row>("POST", `/${p}`, payload) : api<Row>("PATCH", `/${p}/${id}`, payload),
    onSuccess: (row) => {
      qc.invalidateQueries();
      navigate(`/ui/${p}/${row.id}`);
    },
    onError: (e) => setFormError(errMsg(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const payload = toPayload(res, values);
    const check = res.schema.safeParse(payload);
    if (!check.success) {
      const errs: Record<string, string> = {};
      for (const issue of check.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !(key in errs)) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    save.mutate(payload);
  }

  const loading = id !== null && !loaded && !existing.isError;
  return (
    <section className="panel">
      <h1>{id === null ? `New ${res.singular}` : `Edit ${res.singular}`}</h1>
      {existing.isError && <Alert testid={`${p}-alert`} message={errMsg(existing.error)} />}
      {loading ? (
        <Skeleton />
      ) : (
        <form className="form" noValidate onSubmit={submit} data-testid={`${p}-form`}>
          {res.fields
            .filter((f) => !f.server)
            .map((f) => (
              <FieldControl
                key={f.name}
                res={res}
                field={f}
                value={values[f.name] ?? ""}
                error={fieldErrors[f.name]}
                lists={lists}
                onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
              />
            ))}
          {formError && (
            <div role="alert" data-testid={`${p}-form-error`} className="alert">
              {formError}
            </div>
          )}
          <div className="actions">
            <button type="submit" data-testid={`${p}-submit`} disabled={save.isPending}>
              {id === null ? "Create" : "Save"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function ChildTable({ child, parentId }: { child: ChildDef; parentId: string }) {
  const { maps } = useRefData();
  const q = useQuery({
    queryKey: [child.path, "of", parentId],
    queryFn: () => api<Row[]>("GET", child.listUrl(parentId)),
  });
  const title = RESOURCES.find((r) => r.path === child.path)?.title ?? child.path;
  return (
    <div className="child">
      <h2>{title}</h2>
      {q.isPending ? (
        <Skeleton />
      ) : q.isError ? (
        <Alert testid={`${child.path}-alert`} message={errMsg(q.error)} />
      ) : (q.data ?? []).length === 0 ? (
        <div data-testid={`${child.path}-empty`} className="empty">
          None yet.
        </div>
      ) : (
        <RowsTable path={child.path} fields={child.fields} rows={q.data ?? []} refs={maps} />
      )}
    </div>
  );
}

export function DetailPage({ res, id }: { res: ResourceDef; id: string }) {
  const p = res.path;
  const qc = useQueryClient();
  const { maps } = useRefData();
  const one = useQuery({
    queryKey: [p, "one", id],
    queryFn: () => api<Row>("GET", `/${p}/${id}`),
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${p}/${id}/${action}`),
    onMutate: () => setActionError(null),
    onSuccess: (row) => {
      qc.setQueryData([p, "one", id], row);
      qc.invalidateQueries();
    },
    onError: (e) => setActionError(errMsg(e)),
  });

  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${p}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries();
      navigate(`/ui/${p}`);
    },
    onError: (e) => {
      dialog.current?.close();
      setActionError(errMsg(e));
    },
  });

  const row = one.data;
  const message = one.isError ? errMsg(one.error) : actionError;
  const detailFields = useMemo(() => res.fields, [res]);

  if (one.isPending) return <Skeleton />;
  return (
    <section className="panel">
      <h1>
        {res.singular}
        {row && res.display !== "id" ? `: ${String(row[res.display] ?? "")}` : ""}
      </h1>
      {message && <Alert testid={`${p}-alert`} message={message} />}
      {row && (
        <>
          <dl data-testid={`${p}-detail`} className="detail">
            <dt>Id</dt>
            <dd>{row.id}</dd>
            {detailFields.map((f) => (
              <Fragment key={f.name}>
                <dt>{fieldLabel(f)}</dt>
                <dd>{cellText(f, row[f.name], maps)}</dd>
              </Fragment>
            ))}
          </dl>

          <div className="actions">
            {res.canEdit && (
              <button type="button" data-testid={`${p}-edit`} onClick={() => navigate(`/ui/${p}/${id}/edit`)}>
                Edit
              </button>
            )}
            {res.actions.map((a) => (
              <button
                type="button"
                key={a.name}
                data-testid={`${p}-action-${a.name}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.name)}
              >
                {a.label}
              </button>
            ))}
            {res.canDelete && (
              <button type="button" data-testid={`${p}-delete`} onClick={() => dialog.current?.showModal()}>
                Delete
              </button>
            )}
          </div>

          {res.canDelete && (
            <dialog ref={dialog} className="confirm" aria-label="Confirm delete">
              <p>Delete this {res.singular}? This cannot be undone.</p>
              <div className="actions">
                <button
                  type="button"
                  data-testid={`${p}-confirm-delete`}
                  disabled={del.isPending}
                  onClick={() => del.mutate()}
                >
                  Delete
                </button>
                <button type="button" onClick={() => dialog.current?.close()}>
                  Cancel
                </button>
              </div>
            </dialog>
          )}

          {res.children.map((c) => (
            <ChildTable key={c.path} child={c} parentId={id} />
          ))}
        </>
      )}
    </section>
  );
}
