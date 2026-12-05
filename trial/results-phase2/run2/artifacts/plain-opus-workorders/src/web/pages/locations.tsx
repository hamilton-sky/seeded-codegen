import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorMessage } from "../lib/api.ts";
import { keys, useLocationRow, useLocations, check } from "../lib/queries.ts";
import { Link, navigate, ui } from "../lib/router.tsx";
import { Alert, Button, Card, ConfirmDialog, DataTable, DetailList, Field, Input, Page, PageHeader, Row, Skeleton, Td } from "../components/ui.tsx";
import { locationCreateSchema, type Location } from "../../shared/locations.ts";

const P = "locations";

export function LocationsList() {
  const q = useLocations();
  return (
    <Page>
      <PageHeader title="Locations">
        <Button data-testid={`${P}-new`} onClick={() => navigate(ui(`/${P}/new`))}>
          New
        </Button>
      </PageHeader>
      {q.isPending ? (
        <Skeleton />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          <div data-testid={`${P}-empty`}>No locations yet. Add the first one.</div>
        </Card>
      ) : (
        <DataTable testId={`${P}-table`} headers={["Name", "Floor", "Open count"]}>
          {q.data.map((l, i) => (
            <Row key={l.id} testId={`${P}-row-${l.id}`} index={i}>
              <Td>
                <Link href={ui(`/${P}/${l.id}`)} className="font-medium text-primary hover:underline">
                  {l.name}
                </Link>
              </Td>
              <Td>{String(l.floor)}</Td>
              <Td>{String(l.openCount)}</Td>
            </Row>
          ))}
        </DataTable>
      )}
    </Page>
  );
}

export function LocationDetail({ id }: { id: string }) {
  const q = useLocationRow(id);
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.location(id) });
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate(ui(`/${P}`));
    },
    onError: (e) => {
      setConfirm(false);
      setError(errorMessage(e));
    },
  });
  return (
    <Page>
      <PageHeader title={q.data ? q.data.name : "Location"}>
        {q.data ? (
          <>
            <Button variant="outline" data-testid={`${P}-edit`} onClick={() => navigate(ui(`/${P}/${id}/edit`))}>
              Edit
            </Button>
            <Button variant="destructive" data-testid={`${P}-delete`} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        ) : null}
      </PageHeader>
      {error ? <Alert testId={`${P}-alert`}>{error}</Alert> : null}
      {q.isPending ? (
        <Skeleton rows={3} />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : (
        <Card className="mt-3 p-4">
          <DetailList
            testId={`${P}-detail`}
            items={[
              ["Id", q.data.id],
              ["Name", q.data.name],
              ["Floor", String(q.data.floor)],
              ["Open count", String(q.data.openCount)],
            ]}
          />
          <div className="mt-4">
            <Link href={ui(`/work-orders?locationId=${encodeURIComponent(id)}`)} className="text-xs text-primary hover:underline">
              See this location's work orders →
            </Link>
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={confirm}
        title="Delete this location?"
        message="It goes for good. A location with work orders cannot be removed."
        confirmTestId={`${P}-confirm-delete`}
        busy={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

type Draft = { name: string; floor: string };
type DraftStore = {
  values: Draft;
  errors: Record<string, string>;
  formError: string | null;
  reset: (v: Draft) => void;
  set: (k: keyof Draft, v: string) => void;
  setErrors: (e: Record<string, string>, formError?: string | null) => void;
};

const useDraft = create<DraftStore>((set) => ({
  values: { name: "", floor: "" },
  errors: {},
  formError: null,
  reset: (values) => set({ values, errors: {}, formError: null }),
  set: (k, v) => set((s) => ({ values: { ...s.values, [k]: v }, errors: { ...s.errors, [k]: "" } })),
  setErrors: (errors, formError = null) => set({ errors, formError }),
}));

export function LocationForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const row = useLocationRow(id ?? "");
  const qc = useQueryClient();
  const { values, errors, formError, reset, set, setErrors } = useDraft();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) reset({ name: "", floor: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  useEffect(() => {
    if (editing && row.data && loadedFor !== row.data.id) {
      reset({ name: row.data.name, floor: String(row.data.floor) });
      setLoadedFor(row.data.id);
    }
  }, [editing, row.data, loadedFor, reset]);

  const save = useMutation({
    mutationFn: (body: { name: string; floor: number }) =>
      editing ? api<Location>("PATCH", `/${P}/${encodeURIComponent(id!)}`, body) : api<Location>("POST", `/${P}`, body),
    onSuccess: (loc) => {
      qc.setQueryData(keys.location(loc.id), loc);
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate(ui(`/${P}/${loc.id}`));
    },
    onError: (e) => setErrors({}, errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const floorText = values.floor.trim();
    const floor = /^-?\d+$/.test(floorText) ? Number(floorText) : floorText === "" ? undefined : Number.NaN;
    const r = check(locationCreateSchema, { name: values.name, floor });
    if (floorText !== "" && !/^-?\d+$/.test(floorText)) r.errors.floor = "Floor must be a whole number";
    if (Object.keys(r.errors).length || !r.data) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    save.mutate(r.data);
  };

  if (editing && row.isPending) return <Skeleton rows={3} />;
  if (editing && row.isError) return <Alert testId={`${P}-alert`}>{errorMessage(row.error)}</Alert>;

  return (
    <Page>
      <PageHeader title={editing ? "Edit location" : "New location"} />
      <Card className="max-w-lg p-4">
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          {formError ? <Alert testId={`${P}-form-error`}>{formError}</Alert> : null}
          <Field id={`${P}-field-name`} label="Name" error={errors.name}>
            <Input
              id={`${P}-field-name`}
              data-testid={`${P}-field-name`}
              type="text"
              value={values.name}
              aria-invalid={errors.name ? true : undefined}
              onChange={(e) => set("name", e.target.value)}
            />
          </Field>
          <Field id={`${P}-field-floor`} label="Floor" error={errors.floor}>
            <Input
              id={`${P}-field-floor`}
              data-testid={`${P}-field-floor`}
              type="text"
              inputMode="numeric"
              value={values.floor}
              aria-invalid={errors.floor ? true : undefined}
              onChange={(e) => set("floor", e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => navigate(editing ? ui(`/${P}/${id}`) : ui(`/${P}`))}>
              Back
            </Button>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </Page>
  );
}
