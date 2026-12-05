import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { motion } from "motion/react";
import { api, labelOf, parseWhole, queryClient } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  TableShell,
} from "../components/ui.tsx";
import { locationCreateSchema, locationUpdateSchema, type Location } from "../../shared/locations.ts";
import { fieldErrors } from "../../shared/errors.ts";

export function useLocations() {
  return useQuery({ queryKey: ["locations"], queryFn: () => api<Location[]>("GET", "/locations") });
}

export function LocationsList() {
  const q = useLocations();
  return (
    <div>
      <PageHeader
        title="Locations"
        subtitle="Rooms and spaces across campus, with their open work orders"
        actions={
          <Button data-testid="locations-new" onClick={() => navigate("/ui/locations/new")}>
            New
          </Button>
        }
      />
      {q.isPending ? (
        <LoadingBlock />
      ) : q.isError ? (
        <Alert data-testid="locations-alert">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState data-testid="locations-empty" title="No locations yet">
          <p className="text-xs text-muted-foreground">Add the first building or room to start reporting.</p>
        </EmptyState>
      ) : (
        <TableShell data-testid="locations-table">
          <thead>
            <tr>
              <th>{labelOf("name")}</th>
              <th>{labelOf("floor")}</th>
              <th>{labelOf("openCount")}</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((l, i) => (
              <motion.tr
                key={l.id}
                data-testid={`locations-row-${l.id}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.015, 0.3) }}
              >
                <td>
                  <Link href={`/ui/locations/${l.id}`} className="font-medium text-primary hover:underline">
                    {l.name}
                  </Link>
                </td>
                <td className="tabular-nums">{l.floor}</td>
                <td className="tabular-nums">{l.openCount}</td>
              </motion.tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

type Draft = { name: string; floor: string };
const blank: Draft = { name: "", floor: "" };

/** A half-done new-location form survives moving around the app. */
const useNewLocationDraft = create<{ draft: Draft; set: (d: Partial<Draft>) => void; reset: () => void }>()((set) => ({
  draft: blank,
  set: (d) => set((s) => ({ draft: { ...s.draft, ...d } })),
  reset: () => set({ draft: blank }),
}));

export function LocationForm({ id }: { id?: string }) {
  const q = useQuery({
    queryKey: ["locations", id],
    queryFn: () => api<Location>("GET", `/locations/${id}`),
    enabled: !!id,
  });
  if (!id) return <LocationFormBody />;
  if (q.isPending) return <LoadingBlock rows={3} />;
  if (q.isError) return <Alert data-testid="locations-alert">{q.error.message}</Alert>;
  return <LocationFormBody row={q.data} />;
}

function LocationFormBody({ row }: { row?: Location }) {
  const store = useNewLocationDraft();
  const [editDraft, setEditDraft] = useState<Draft>(row ? { name: row.name, floor: String(row.floor) } : blank);
  const draft = row ? editDraft : store.draft;
  const setDraft = (d: Partial<Draft>) => (row ? setEditDraft((s) => ({ ...s, ...d })) : store.set(d));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      row ? api<Location>("PATCH", `/locations/${row.id}`, body) : api<Location>("POST", "/locations", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["locations", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      if (!row) store.reset();
      navigate(`/ui/locations/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const raw = { name: draft.name, floor: parseWhole(draft.floor) };
    const result = row
      ? locationUpdateSchema.safeParse({ ...raw, floor: raw.floor ?? "" })
      : locationCreateSchema.safeParse(raw);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  };

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title={row ? `Edit ${row.name}` : "New location"} />
      <Card className="p-4">
        <form onSubmit={submit} noValidate className="grid gap-4">
          {formError ? <Alert data-testid="locations-form-error">{formError}</Alert> : null}
          <Field id="locations-field-name" label={labelOf("name")} error={errors.name}>
            <Input
              id="locations-field-name"
              data-testid="locations-field-name"
              value={draft.name}
              aria-invalid={errors.name ? true : undefined}
              onChange={(e) => setDraft({ name: e.target.value })}
            />
          </Field>
          <Field id="locations-field-floor" label={labelOf("floor")} error={errors.floor}>
            <Input
              id="locations-field-floor"
              data-testid="locations-field-floor"
              inputMode="numeric"
              placeholder="-3 to 40"
              value={draft.floor}
              aria-invalid={errors.floor ? true : undefined}
              onChange={(e) => setDraft({ floor: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => window.history.back()}>
              Back
            </Button>
            <Button type="submit" data-testid="locations-submit" disabled={save.isPending}>
              {row ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function LocationDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["locations", id], queryFn: () => api<Location>("GET", `/locations/${id}`) });
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/locations/${id}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["locations", id] });
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      navigate("/ui/locations");
    },
    onError: (e) => {
      setConfirm(false);
      setError(e.message);
    },
  });

  if (q.isPending) return <LoadingBlock rows={4} />;
  if (q.isError) return <Alert data-testid="locations-alert">{q.error.message}</Alert>;
  const l = q.data;
  return (
    <div className="grid gap-4">
      <PageHeader
        title={l.name}
        subtitle={<Link href="/ui/locations" className="hover:underline">← All locations</Link>}
        actions={
          <>
            <Button variant="outline" data-testid="locations-edit" onClick={() => navigate(`/ui/locations/${l.id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="locations-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {error ? <Alert data-testid="locations-alert">{error}</Alert> : null}
      <DetailList
        data-testid="locations-detail"
        items={[
          ["Id", <span className="font-mono text-[11px]">{l.id}</span>],
          [labelOf("name"), l.name],
          [labelOf("floor"), String(l.floor)],
          [labelOf("openCount"), String(l.openCount)],
        ]}
      />
      <div>
        <Button variant="secondary" size="sm" onClick={() => navigate(`/ui/work-orders?locationId=${encodeURIComponent(l.id)}`)}>
          See its work orders
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Delete this location?"
        description={`${l.name} will be removed. A location that has work orders cannot be removed.`}
        confirmTestId="locations-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
