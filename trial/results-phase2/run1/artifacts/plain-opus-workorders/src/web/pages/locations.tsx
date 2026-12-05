import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import { createDraftStore, keys, useLocationRow, useLocations } from "../lib/queries.ts";
import { toNumberish, zodErrors, type FieldErrors } from "../lib/utils.ts";
import { Alert, Button, Card, ConfirmDialog, DataTable, DescriptionList, Field, Input, LinkButton, Loading, PageHeader, Row, Td } from "../components/ui.tsx";
import { locationCreateSchema, locationUpdateSchema, type Location } from "../../shared/locations.ts";

export function LocationsList() {
  const q = useLocations();
  return (
    <>
      <PageHeader
        title="Locations"
        subtitle="Rooms and spaces across campus, with their open work orders"
        actions={
          <LinkButton to="/locations/new" data-testid="locations-new">
            New
          </LinkButton>
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert testId="locations-alert">{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid="locations-empty" className="p-8 text-center text-muted-foreground">
          No locations yet. Add the first one with New.
        </Card>
      ) : (
        <DataTable testId="locations-table" headers={["Name", "Floor", "Open count"]}>
          {q.data.map((l, i) => (
            <Row key={l.id} testId={`locations-row-${l.id}`} index={i}>
              <Td>
                <Link to={`/locations/${l.id}`} className="font-medium text-primary hover:underline">
                  {l.name}
                </Link>
              </Td>
              <Td className="tabular-nums">{l.floor}</Td>
              <Td className="tabular-nums">{l.openCount}</Td>
            </Row>
          ))}
        </DataTable>
      )}
    </>
  );
}

export function LocationDetail({ id }: { id: string }) {
  const q = useLocationRow(id);
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/locations/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.location(id) });
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate("/locations");
    },
    onSettled: () => setConfirm(false),
  });
  if (q.isPending) return <Loading rows={4} />;
  if (q.isError) return <Alert testId="locations-alert">{errorMessage(q.error)}</Alert>;
  const l = q.data;
  return (
    <>
      <PageHeader
        title={l.name}
        subtitle={<Link to="/locations" className="hover:underline">← Locations</Link>}
        actions={
          <>
            <LinkButton variant="secondary" to={`/locations/${l.id}/edit`} data-testid="locations-edit">
              Edit
            </LinkButton>
            <Button variant="destructive" data-testid="locations-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {del.isError ? (
        <div className="mb-3">
          <Alert testId="locations-alert">{errorMessage(del.error)}</Alert>
        </div>
      ) : null}
      <Card className="p-4">
        <DescriptionList
          testId="locations-detail"
          items={[
            ["Id", <span className="font-mono text-xs">{l.id}</span>],
            ["Name", l.name],
            ["Floor", String(l.floor)],
            ["Open count", String(l.openCount)],
          ]}
        />
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        <Link to={`/work-orders?locationId=${encodeURIComponent(l.id)}`} className="text-primary hover:underline">
          See this location's work orders →
        </Link>
      </p>
      <ConfirmDialog
        open={confirm}
        busy={del.isPending}
        testId="locations-confirm-delete"
        title="Delete this location?"
        body={`${l.name} will be removed. A location with work orders cannot be removed.`}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

type Draft = { name: string; floor: string };
const useDrafts = createDraftStore<Draft>();
const EMPTY: Draft = { name: "", floor: "" };

export function LocationForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const row = useLocationRow(id ?? "");
  const key = id ?? "new";
  const draft = useDrafts((s) => s.drafts[key]) ?? EMPTY;
  const put = useDrafts((s) => s.put);
  const clear = useDrafts((s) => s.clear);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    if (editing && row.data) put(key, { name: row.data.name, floor: String(row.data.floor) });
  }, [editing, row.data, key, put]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Location>("PATCH", `/locations/${encodeURIComponent(id)}`, body) : api<Location>("POST", "/locations", body),
    onSuccess: (l) => {
      qc.setQueryData(keys.location(l.id), l);
      qc.invalidateQueries({ queryKey: keys.locations });
      clear(key);
      navigate(`/locations/${l.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  if (editing && row.isPending) return <Loading rows={3} />;
  if (editing && row.isError) return <Alert testId="locations-alert">{errorMessage(row.error)}</Alert>;

  const set = (f: keyof Draft, v: string) => put(key, { ...draft, [f]: v });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = { name: draft.name, floor: toNumberish(draft.floor) };
    const parsed = (editing ? locationUpdateSchema.required() : locationCreateSchema).safeParse(body);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader title={editing ? `Edit ${row.data?.name ?? "location"}` : "New location"} subtitle={<Link to="/locations" className="hover:underline">← Locations</Link>} />
      <Card className="max-w-lg p-4">
        <form noValidate onSubmit={submit} className="grid gap-3">
          {formError ? <Alert testId="locations-form-error">{formError}</Alert> : null}
          <Field id="locations-field-name" label="Name" error={errors.name}>
            <Input id="locations-field-name" data-testid="locations-field-name" type="text" value={draft.name} aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "locations-field-name-error" : undefined} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field id="locations-field-floor" label="Floor" error={errors.floor} hint="From -3 (basements) to 40">
            <Input id="locations-field-floor" data-testid="locations-field-floor" type="text" inputMode="numeric" value={draft.floor} aria-invalid={errors.floor ? true : undefined} aria-describedby={errors.floor ? "locations-field-floor-error" : undefined} onChange={(e) => set("floor", e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="locations-submit" disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <LinkButton variant="ghost" to={editing ? `/locations/${id}` : "/locations"}>
              Cancel
            </LinkButton>
          </div>
        </form>
      </Card>
    </>
  );
}
