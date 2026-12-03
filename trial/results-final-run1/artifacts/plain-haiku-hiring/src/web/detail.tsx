import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "./api.ts";
import { fetchRows, formatValue, labelFor, refPathsOf, useRefNames, type Row } from "./format.ts";
import { navigate } from "./router.ts";
import { findResource, type ChildDef, type ResourceDef } from "./resources.ts";

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const p = def.path;
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const rowQuery = useQuery({
    queryKey: ["row", p, id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
  });
  const refName = useRefNames(refPathsOf(def.fields));

  const move = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `${p}/${id}/${action}`),
    onSuccess: (updated) => {
      setError(null);
      qc.setQueryData(["row", p, id], updated);
      void qc.invalidateQueries();
    },
    onError: (failure) => setError(errorMessage(failure)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `${p}/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      navigate(`/ui/${p}`);
    },
    onError: (failure) => {
      setConfirming(false);
      setError(errorMessage(failure));
    },
  });

  const shown = error ?? (rowQuery.isError ? errorMessage(rowQuery.error) : null);
  const data = rowQuery.data;

  return (
    <section className="page" aria-busy={rowQuery.isPending || undefined}>
      <header className="page-head">
        <h1>{p}</h1>
      </header>

      {shown ? (
        <div role="alert" data-testid={`${p}-alert`} className="alert">
          {shown}
        </div>
      ) : null}

      {data ? (
        <>
          <dl data-testid={`${p}-detail`} className="detail">
            <dt>Id</dt>
            <dd>{data.id}</dd>
            {def.fields.map((field) => (
              <Fragment key={field.name}>
                <dt>{labelFor(field.name)}</dt>
                <dd>{formatValue(field, data[field.name], refName)}</dd>
              </Fragment>
            ))}
          </dl>

          <div className="actions">
            <button type="button" data-testid={`${p}-edit`} onClick={() => navigate(`/ui/${p}/${id}/edit`)}>
              Edit
            </button>
            <button type="button" data-testid={`${p}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </button>
            {def.actions.map((action) => (
              <button
                type="button"
                key={action.name}
                data-testid={`${p}-action-${action.name}`}
                disabled={move.isPending}
                onClick={() => move.mutate(action.name)}
              >
                {action.label}
              </button>
            ))}
          </div>

          {confirming ? (
            <dialog open className="confirm">
              <p>Delete this {p} row? This cannot be undone.</p>
              <button
                type="button"
                data-testid={`${p}-confirm-delete`}
                onClick={() => remove.mutate()}
              >
                Delete
              </button>
              <button type="button" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </dialog>
          ) : null}

          {def.children.map((child) => (
            <ChildTable key={child.path} parent={def} parentId={id} child={child} />
          ))}
        </>
      ) : null}
    </section>
  );
}

// The rows of a child resource that refer to this row, without the column of the parent reference.
function ChildTable({
  parent,
  parentId,
  child,
}: {
  parent: ResourceDef;
  parentId: string;
  child: ChildDef;
}) {
  const childDef = findResource(child.path);
  const p = child.path;
  const rowsQuery = useQuery({
    queryKey: ["rows", "child", parent.path, parentId, p],
    queryFn: () => fetchRows(`${parent.path}/${parentId}/${p}`),
    enabled: childDef !== undefined,
  });
  const refName = useRefNames(refPathsOf(childDef?.fields ?? []));
  if (!childDef) return null;

  const columns = childDef.fields.filter(
    (field) => field.kind !== "longtext" && field.name !== child.parentField,
  );
  const rows = rowsQuery.data ?? [];

  return (
    <section className="child" aria-busy={rowsQuery.isPending || undefined}>
      <h2>{labelFor(p)}</h2>
      {rowsQuery.isError ? <p className="alert">{errorMessage(rowsQuery.error)}</p> : null}
      {!rowsQuery.isPending && !rowsQuery.isError && rows.length === 0 ? (
        <p data-testid={`${p}-empty`}>Nothing here yet.</p>
      ) : null}
      {!rowsQuery.isPending && !rowsQuery.isError && rows.length > 0 ? (
        <table data-testid={`${p}-table`}>
          <thead>
            <tr>
              {columns.map((field) => (
                <th key={field.name}>{labelFor(field.name)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`${p}-row-${row.id}`}>
                {columns.map((field, index) => {
                  const text = formatValue(field, row[field.name], refName);
                  return (
                    <td key={field.name}>
                      {index === 0 ? (
                        <a
                          href={`/ui/${p}/${row.id}`}
                          onClick={(event) => {
                            event.preventDefault();
                            navigate(`/ui/${p}/${row.id}`);
                          }}
                        >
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
      ) : null}
    </section>
  );
}
