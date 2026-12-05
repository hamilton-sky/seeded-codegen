import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { api } from "../lib/api";
import { Alert, Busy, Button } from "./ui";

interface DetailViewProps {
  path: string;
  id: string;
  title: string;
  rows: [string, string][] | undefined;
  isPending: boolean;
  error: Error | null;
  actions?: { name: string; label: string }[];
  children?: ReactNode;
}

function failure(err: unknown): string {
  return err instanceof Error ? err.message : "Request failed";
}

export function DetailView({ path, id, title, rows, isPending, error, actions = [], children }: DetailViewProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api.del(`/${path}/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      navigate(`/${path}`);
    },
    onError: (err) => {
      setConfirming(false);
      setActionError(failure(err));
    },
  });

  const act = useMutation({
    mutationFn: (name: string) => api.post<unknown>(`/${path}/${id}/${name}`),
    onMutate: () => setActionError(null),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
    onError: (err) => setActionError(failure(err)),
  });

  const message = error?.message ?? actionError;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link to={`/${path}`} className="text-sm text-muted-foreground hover:underline">
            ← Back to list
          </Link>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        {rows && (
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button
                key={action.name}
                variant="outline"
                data-testid={`${path}-action-${action.name}`}
                disabled={act.isPending}
                onClick={() => act.mutate(action.name)}
              >
                {action.label}
              </Button>
            ))}
            <Button variant="outline" data-testid={`${path}-edit`} onClick={() => navigate(`/${path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid={`${path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </div>
        )}
      </div>

      {message && <Alert testid={`${path}-alert`}>{message}</Alert>}
      {isPending && <Busy />}

      {rows && (
        <dl
          data-testid={`${path}-detail`}
          className="grid gap-x-8 gap-y-3 rounded-xl border border-border bg-card p-5 text-sm shadow-sm sm:grid-cols-[max-content_1fr]"
        >
          {rows.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}

      {rows && children}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <dialog
            open
            aria-modal="true"
            aria-labelledby={`${path}-delete-title`}
            className="m-0 w-full max-w-md rounded-xl border border-border bg-card p-6 text-foreground shadow-lg"
          >
            <h2 id={`${path}-delete-title`} className="font-serif text-lg font-semibold">
              Delete this {title.toLowerCase()}?
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">This can't be undone.</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                data-testid={`${path}-confirm-delete`}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Delete
              </Button>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
}
