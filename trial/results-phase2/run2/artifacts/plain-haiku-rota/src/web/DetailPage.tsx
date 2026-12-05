import { Fragment, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorText } from "./api.ts";
import { useCollection, useLookups, useRow } from "./data.ts";
import { Link, navigate } from "./router.tsx";
import { cellText, fieldLabel, type Lookups, type ResourceDef, type Row } from "./resources.ts";
import { RowsTable } from "./ListPage.tsx";

function titleOf(def: ResourceDef, row: Row): string {
  if (def.path === "volunteers") return String(row.fullName);
  if (def.path === "shifts") return String(row.title);
  return "Sign-up";
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const row = useRow(def.path, id);
  const lookups = useLookups();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const p = def.path;

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${p}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries();
      navigate(`/${p}`);
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorText(e));
    },
  });

  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${p}/${id}/${name}`),
    onSuccess: () => {
      setAlert(null);
      qc.invalidateQueries();
    },
    onError: (e) => setAlert(errorText(e)),
  });

  if (row.isPending) {
    return (
      <section className="page" aria-busy="true">
        <div className="skeleton" />
      </section>
    );
  }
  if (row.error || !row.data) {
    return (
      <section className="page">
        <div role="alert" className="alert" data-testid={`${p}-alert`}>
          {errorText(row.error)}
        </div>
      </section>
    );
  }

  const r = row.data;
  return (
    <section className="page">
      <header className="page-head">
        <h1>{titleOf(def, r)}</h1>
        <div className="actions">
          {def.editable && (
            <Link to={`/${p}/${id}/edit`} testId={`${p}-edit`} className="button">
              Edit
            </Link>
          )}
          {def.child?.signUp && (
            <Link to={`/signups/new?shiftId=${encodeURIComponent(id)}`} testId="shifts-sign-up" className="button">
              Sign up a volunteer
            </Link>
          )}
          {def.deletable && (
            <button type="button" className="danger" data-testid={`${p}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </button>
          )}
          {r.status !== "cancelled" &&
            def.actions.map((a) => (
              <button
                key={a.name}
                type="button"
                className="button"
                data-testid={`${p}-action-${a.name}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.name)}
              >
                {a.label}
              </button>
            ))}
        </div>
      </header>

      {alert && (
        <div role="alert" className="alert" data-testid={`${p}-alert`}>
          {alert}
        </div>
      )}

      <dl className="detail" data-testid={`${p}-detail`}>
        <dt>Id</dt>
        <dd>{r.id}</dd>
        {def.columns.map((c) => (
          <Fragment key={c}>
            <dt>{fieldLabel(c)}</dt>
            <dd>{cellText(c, r, lookups)}</dd>
          </Fragment>
        ))}
      </dl>

      {def.child && <ChildTable def={def} id={id} lookups={lookups} />}

      {confirming && (
        <dialog open className="dialog">
          <p>Delete this {def.singular}? This cannot be undone.</p>
          <div className="actions">
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button type="button" className="danger" data-testid={`${p}-confirm-delete`} onClick={() => remove.mutate()}>
              Delete
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}

// The sign-ups that refer to this row, listed on its page.
function ChildTable({ def, id, lookups }: { def: ResourceDef; id: string; lookups: Lookups }) {
  const child = def.child!;
  const rows = useCollection("signups", `?${child.param}=${encodeURIComponent(id)}`);
  return (
    <section className="child">
      <h2>Sign-ups</h2>
      {rows.isPending && <div className="skeleton" aria-busy="true" />}
      {rows.error && (
        <div role="alert" className="alert" data-testid="signups-alert">
          {errorText(rows.error)}
        </div>
      )}
      {rows.data && rows.data.length === 0 && <p className="empty" data-testid="signups-empty">No sign-ups yet.</p>}
      {rows.data && rows.data.length > 0 && (
        <RowsTable path="signups" columns={child.columns} rows={rows.data} lookups={lookups} />
      )}
    </section>
  );
}
