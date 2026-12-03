import { Fragment, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { messageOf, request, type Row } from "../lib/api";
import { navigate } from "../lib/router";
import { useRefData } from "../lib/data";
import { ResultTable } from "../components/ResultTable";
import { Alert, Button, Skeleton } from "../components/ui";
import {
  columnsOf,
  fieldLabel,
  formatValue,
  resourceByPath,
  type Lookups,
  type Resource,
} from "../resources";

export function DetailPage({ resource, id }: { resource: Resource; id: string }) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: [resource.path, "detail", id],
    queryFn: () => request<Row>("GET", `/${resource.path}/${id}`),
  });
  const refs = useRefData(resource);

  const act = useMutation({
    mutationFn: (action: string) => request<Row>("POST", `/${resource.path}/${id}/${action}`),
    onSuccess: (row) => {
      setActionError(null);
      queryClient.setQueryData([resource.path, "detail", id], row);
      void queryClient.invalidateQueries();
    },
    onError: (error) => setActionError(messageOf(error)),
  });

  const remove = useMutation({
    mutationFn: () => request<void>("DELETE", `/${resource.path}/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      navigate(`/ui/${resource.path}`);
    },
    onError: (error) => {
      dialogRef.current?.close();
      setActionError(messageOf(error));
    },
  });

  const row = detail.data;
  const errorText = actionError ?? (detail.isError ? messageOf(detail.error) : null);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{resource.singular.charAt(0).toUpperCase() + resource.singular.slice(1)}</h1>
        {row && (
          <div className="flex gap-2">
            <Button variant="outline" data-testid={`${resource.path}-edit`} onClick={() => navigate(`/ui/${resource.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid={`${resource.path}-delete`} onClick={() => dialogRef.current?.showModal()}>
              Delete
            </Button>
          </div>
        )}
      </div>

      {errorText && <Alert testId={`${resource.path}-alert`}>{errorText}</Alert>}
      {!row && !detail.isError && (
        <div aria-busy={true}>
          <Skeleton />
        </div>
      )}

      {row && (
        <>
          <dl
            data-testid={`${resource.path}-detail`}
            className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border border-border bg-card p-4 text-sm"
          >
            <dt className="text-muted-foreground">Id</dt>
            <dd>{id}</dd>
            {resource.fields.map((field) => (
              <Fragment key={field.name}>
                <dt className="text-muted-foreground">{fieldLabel(field)}</dt>
                <dd>{formatValue(field, row[field.name], refs.lookups)}</dd>
              </Fragment>
            ))}
          </dl>

          {resource.actions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {resource.actions.map((action) => (
                <Button
                  key={action.name}
                  variant="outline"
                  data-testid={`${resource.path}-action-${action.name}`}
                  disabled={act.isPending}
                  onClick={() => act.mutate(action.name)}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          )}

          {resource.children.map((child) => (
            <ChildTable
              key={child.path}
              parent={resource}
              parentId={id}
              childPath={child.path}
              refField={child.refField}
              lookups={refs.lookups}
            />
          ))}

          <dialog
            ref={dialogRef}
            className="w-full max-w-sm rounded-lg border border-border bg-card p-5 text-foreground shadow-lg backdrop:bg-black/60"
          >
            <h2 className="text-base font-semibold">Delete this {resource.singular}?</h2>
            <p className="mt-1 text-sm text-muted-foreground">This cannot be undone.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => dialogRef.current?.close()}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                data-testid={`${resource.path}-confirm-delete`}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Delete
              </Button>
            </div>
          </dialog>
        </>
      )}
    </motion.div>
  );
}

/** The child rows that refer to this row, listed by the server at /<parent>/<id>/<child>. */
function ChildTable({
  parent,
  parentId,
  childPath,
  refField,
  lookups,
}: {
  parent: Resource;
  parentId: string;
  childPath: string;
  refField: string;
  lookups: Lookups;
}) {
  const child = resourceByPath(childPath);
  const listing = useQuery({
    queryKey: [parent.path, "children", parentId, childPath],
    queryFn: () => request<Row[]>("GET", `/${parent.path}/${parentId}/${childPath}`),
  });
  const columns = columnsOf(child, refField);
  const rows = listing.data ?? [];

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">{child.plural}</h2>
      <div aria-busy={listing.isFetching ? true : undefined} className="flex flex-col gap-2">
        {listing.isError && <Alert testId={`${childPath}-alert`}>{messageOf(listing.error)}</Alert>}
        {!listing.isError && !listing.data && <Skeleton />}
        {listing.data && rows.length === 0 && (
          <div
            data-testid={`${childPath}-empty`}
            className="rounded-lg border border-border bg-card p-4 text-center text-muted-foreground"
          >
            None yet.
          </div>
        )}
        {listing.data && rows.length > 0 && (
          <ResultTable resource={child} columns={columns} rows={rows} lookups={lookups} testId={`${childPath}-table`} />
        )}
      </div>
    </section>
  );
}
