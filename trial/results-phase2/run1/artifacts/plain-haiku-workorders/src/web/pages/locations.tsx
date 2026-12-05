import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { locationInput } from "../../shared/locations.ts";
import { api, errorMessage } from "../lib/api.ts";
import { queryClient } from "../lib/query.ts";
import { Link, navigate } from "../lib/router.tsx";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  LinkButton,
  Loading,
  PageHeader,
  Panel,
  Table,
  Td,
  Th,
} from "../components/ui.tsx";
import type { Location } from "../lib/work-orders.ts";

const locationsKey = ["locations"] as const;

export function LocationsList() {
  const list = useQuery({
    queryKey: locationsKey,
    queryFn: () => api<Location[]>("GET", "/locations"),
  });

  return (
    <>
      <PageHeader
        title="Locations"
        action={
          <LinkButton to="/ui/locations/new" data-testid="locations-new">
            New
          </LinkButton>
        }
      />
      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <Alert data-testid="locations-alert">{errorMessage(list.error)}</Alert>
      ) : list.data.length === 0 ? (
        <p data-testid="locations-empty" className="text-muted">
          No locations yet.
        </p>
      ) : (
        <Table testId="locations-table">
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Floor</Th>
              <Th>Open count</Th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((row) => (
              <tr key={row.id} data-testid={`locations-row-${row.id}`} className="transition-colors hover:bg-accent/60">
                <Td>
                  <Link to={`/ui/locations/${row.id}`} className="text-primary underline-offset-2 hover:underline">
                    {row.name}
                  </Link>
                </Td>
                <Td>{row.floor}</Td>
                <Td>{row.openCount}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}

export function LocationDetail({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const location = useQuery({
    queryKey: [...locationsKey, id],
    queryFn: () => api<Location>("GET", `/locations/${id}`),
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/locations/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: locationsKey });
      navigate("/ui/locations");
    },
    onError: () => setConfirming(false),
  });

  const error = location.error ?? remove.error;
  if (location.isPending) return <Loading />;
  if (location.error) return <Alert data-testid="locations-alert">{errorMessage(location.error)}</Alert>;
  const row = location.data;

  return (
    <>
      <PageHeader title={row.name} />
      {error ? <Alert data-testid="locations-alert">{errorMessage(error)}</Alert> : null}
      <Panel className="mb-3 max-w-xl">
        <dl data-testid="locations-detail" className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
          <dt className="text-muted">Id</dt>
          <dd>{row.id}</dd>
          <dt className="text-muted">Name</dt>
          <dd>{row.name}</dd>
          <dt className="text-muted">Floor</dt>
          <dd>{row.floor}</dd>
          <dt className="text-muted">Open count</dt>
          <dd>{row.openCount}</dd>
        </dl>
      </Panel>
      <div className="flex flex-wrap gap-2">
        <LinkButton to={`/ui/locations/${id}/edit`} variant="outline" data-testid="locations-edit">
          Edit
        </LinkButton>
        <Button variant="destructive" data-testid="locations-delete" onClick={() => setConfirming(true)}>
          Delete
        </Button>
        <LinkButton to={`/ui/work-orders?locationId=${id}`} variant="ghost">
          Work orders here
        </LinkButton>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete this location?"
        message="A location that has work orders cannot be removed."
        confirmLabel="Delete"
        confirmTestId="locations-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

/** Creates a location, or edits one when `id` is given. */
export function LocationForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const location = useQuery({
    queryKey: [...locationsKey, id],
    queryFn: () => api<Location>("GET", `/locations/${id}`),
    enabled: editing,
  });

  if (editing && location.isPending) return <Loading />;
  if (editing && location.error) return <Alert data-testid="locations-alert">{errorMessage(location.error)}</Alert>;
  return <LocationFormBody key={id ?? "new"} id={id} initial={location.data} />;
}

function LocationFormBody({ id, initial }: { id?: string; initial?: Location }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [floor, setFloor] = useState(initial ? String(initial.floor) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: { name: string; floor: number }) =>
      id ? api<Location>("PATCH", `/locations/${id}`, body) : api<Location>("POST", "/locations", body),
    onSuccess: async (row) => {
      await queryClient.invalidateQueries({ queryKey: locationsKey });
      navigate(`/ui/locations/${row.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const text = floor.trim();
    const floorValue = text === "" ? undefined : /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
    const parsed = locationInput.safeParse({ name, floor: floorValue });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader title={id ? "Edit location" : "New location"} />
      <form onSubmit={submit} noValidate className="grid max-w-md gap-3">
        <Field id="locations-field-name" label="Name" error={errors.name}>
          <Input
            id="locations-field-name"
            data-testid="locations-field-name"
            type="text"
            value={name}
            aria-invalid={errors.name ? "true" : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id="locations-field-floor" label="Floor" error={errors.floor}>
          <Input
            id="locations-field-floor"
            data-testid="locations-field-floor"
            type="text"
            value={floor}
            aria-invalid={errors.floor ? "true" : undefined}
            onChange={(e) => setFloor(e.target.value)}
          />
        </Field>
        {formError ? <Alert data-testid="locations-form-error">{formError}</Alert> : null}
        <div className="flex gap-2">
          <Button type="submit" data-testid="locations-submit" disabled={save.isPending}>
            {id ? "Save" : "Create"}
          </Button>
          <LinkButton to={id ? `/ui/locations/${id}` : "/ui/locations"} variant="ghost">
            Back
          </LinkButton>
        </div>
      </form>
    </>
  );
}
