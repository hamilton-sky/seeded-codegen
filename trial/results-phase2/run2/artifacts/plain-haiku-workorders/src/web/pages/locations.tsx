import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { check } from "../../shared/check.ts";
import { locationInput } from "../../shared/locations.ts";
import type { LocationRecord } from "../../shared/models.ts";
import { api, errorMessage } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import { useLocation, useLocations } from "../lib/queries.ts";
import { useSession } from "../lib/session.ts";
import { Alert } from "../components/ui/alert.tsx";
import { Button } from "../components/ui/button.tsx";
import { ConfirmDialog } from "../components/ui/dialog.tsx";
import { Field, Input } from "../components/ui/form.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { DetailList, Empty, PageFrame, TableWrap } from "../components/page.tsx";

export function LocationsListPage() {
  const query = useLocations();
  const rows = query.data ?? [];

  return (
    <PageFrame
      title="Locations"
      actions={
        <Button data-testid="locations-new" onClick={() => navigate("/ui/locations/new")}>
          New
        </Button>
      }
    >
      {query.isPending ? (
        <div aria-busy="true" className="space-y-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : null}
      {query.isError ? <Alert data-testid="locations-alert">{errorMessage(query.error)}</Alert> : null}
      {query.isSuccess && rows.length === 0 ? (
        <Empty testId="locations-empty">No locations yet. Add the first one.</Empty>
      ) : null}
      {query.isSuccess && rows.length > 0 ? (
        <TableWrap>
          <table data-testid="locations-table" className="w-full text-left text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Floor</th>
                <th className="px-3 py-2 font-medium">Open count</th>
                <th className="px-3 py-2 font-medium">Id</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-testid={`locations-row-${row.id}`} className="border-t border-border hover:bg-muted/50">
                  <td className="px-3 py-2">
                    <Link to={`/ui/locations/${row.id}`} className="font-medium text-primary hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{row.floor}</td>
                  <td className="px-3 py-2">{row.openCount}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : null}
    </PageFrame>
  );
}

// /ui/locations/new (no id) and /ui/locations/:id/edit (with id).
export function LocationFormPage({ id }: { id?: string }) {
  if (!id) return <LocationForm />;
  return <LocationEditPage id={id} />;
}

function LocationEditPage({ id }: { id: string }) {
  const query = useLocation(id);
  if (query.isPending) {
    return (
      <PageFrame title="Edit location">
        <div aria-busy="true">
          <Skeleton className="h-32" />
        </div>
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Edit location">
        <Alert data-testid="locations-alert">{errorMessage(query.error)}</Alert>
      </PageFrame>
    );
  }
  return <LocationForm initial={query.data} />;
}

function LocationForm({ initial }: { initial?: LocationRecord }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "");
  const [floor, setFloor] = useState(initial ? String(initial.floor) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      initial
        ? api.patch<LocationRecord>(`/locations/${initial.id}`, body)
        : api.post<LocationRecord>("/locations", body),
    onSuccess: async (row) => {
      await queryClient.invalidateQueries({ queryKey: ["locations"] });
      navigate(`/ui/locations/${row.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const result = check(locationInput, {
      name,
      floor: floor.trim() === "" ? undefined : Number(floor),
    });
    if (!result.ok) {
      setErrors(Object.fromEntries(result.issues.map((issue) => [issue.field, issue.message])));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <PageFrame title={initial ? `Edit ${initial.name}` : "New location"}>
      <form onSubmit={submit} noValidate className="max-w-lg space-y-4 rounded-lg border border-border bg-card p-4">
        <Field id="locations-field-name" label="Name" error={errors.name}>
          <Input
            id="locations-field-name"
            data-testid="locations-field-name"
            value={name}
            aria-invalid={errors.name ? true : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id="locations-field-floor" label="Floor" error={errors.floor}>
          <Input
            id="locations-field-floor"
            data-testid="locations-field-floor"
            value={floor}
            aria-invalid={errors.floor ? true : undefined}
            onChange={(e) => setFloor(e.target.value)}
          />
        </Field>
        {formError ? <Alert data-testid="locations-form-error">{formError}</Alert> : null}
        <div className="flex gap-2">
          <Button type="submit" data-testid="locations-submit" disabled={save.isPending}>
            {initial ? "Save" : "Create"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => navigate(initial ? `/ui/locations/${initial.id}` : "/ui/locations")}
          >
            Cancel
          </Button>
        </div>
      </form>
    </PageFrame>
  );
}

export function LocationDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const role = useSession((s) => s.role);
  const query = useLocation(id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api.delete(`/locations/${id}`),
    onSuccess: async () => {
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["locations"] });
      navigate("/ui/locations");
    },
    onError: (err) => {
      setConfirmOpen(false);
      setActionError(errorMessage(err));
    },
  });

  const message = query.isError ? errorMessage(query.error) : actionError;
  const row = query.data;

  return (
    <PageFrame
      title={row?.name ?? "Location"}
      actions={
        row ? (
          <>
            <Button variant="outline" data-testid="locations-edit" onClick={() => navigate(`/ui/locations/${id}/edit`)}>
              Edit
            </Button>
            {role === "supervisor" ? (
              <Button variant="destructive" data-testid="locations-delete" onClick={() => setConfirmOpen(true)}>
                Delete
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {query.isPending ? (
        <div aria-busy="true">
          <Skeleton className="h-32" />
        </div>
      ) : null}
      {message ? <Alert data-testid="locations-alert">{message}</Alert> : null}
      {row ? (
        <DetailList
          testId="locations-detail"
          rows={[
            ["Id", row.id],
            ["Name", row.name],
            ["Floor", String(row.floor)],
            ["Open count", String(row.openCount)],
          ]}
        />
      ) : null}
      <ConfirmDialog
        open={confirmOpen}
        title="Delete this location?"
        body="The location will be removed. A location with work orders cannot be removed."
        confirmTestId="locations-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onDismiss={() => setConfirmOpen(false)}
      />
    </PageFrame>
  );
}
