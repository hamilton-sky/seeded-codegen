import { useEffect, useState, type FormEvent } from "react";
import { Alert, Box, Button, Paper, Stack, TextField } from "@mui/material";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorText, queryClient, type Reading, type Van } from "./api";
import { Link, navigate, useRoute } from "./router";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  Field,
  Page,
  show,
  type Column,
} from "./ui";
import { readingColumns } from "./readings";

const P = "vans";
export const FUELS = ["diesel", "petrol", "electric"] as const;

export function useVans(fuel?: string) {
  return useQuery({
    queryKey: ["vans", fuel ?? ""],
    queryFn: () => api<Van[]>(fuel ? `/vans?fuel=${encodeURIComponent(fuel)}` : "/vans"),
  });
}

/* ---------- list ---------- */

const useVanFilters = create<{ fuel: string; set: (v: string) => void }>((set) => ({
  fuel: "",
  set: (fuel) => set({ fuel }),
}));

const vanColumns: Column<Van>[] = [
  { field: "plate", render: (v) => <Link to={`/ui/vans/${v.id}`}>{v.plate}</Link> },
  { field: "make", render: (v) => v.make },
  { field: "fuel", render: (v) => v.fuel },
  { field: "tankLitres", render: (v) => show(v.tankLitres), align: "right" },
  { field: "odometerKm", render: (v) => show(v.odometerKm), align: "right" },
  { field: "readingCount", render: (v) => show(v.readingCount), align: "right" },
  { field: "litresTotal", render: (v) => show(v.litresTotal), align: "right" },
  { field: "costTotal", render: (v) => show(v.costTotal), align: "right" },
];

export function VanList() {
  const { query } = useRoute();
  const applied = query.get("fuel") ?? "";
  const draft = useVanFilters();
  useEffect(() => {
    draft.set(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied]);
  const q = useVans(applied);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const f = draft.fuel.trim();
    navigate(f ? `/ui/vans?fuel=${encodeURIComponent(f)}` : "/ui/vans");
  };
  const clear = () => {
    draft.set("");
    navigate("/ui/vans");
  };

  return (
    <Page
      title="Vans"
      actions={
        <Button variant="contained" data-testid="vans-new" onClick={() => navigate("/ui/vans/new")}>
          New
        </Button>
      }
    >
      <Paper variant="outlined" sx={{ p: 1.5, mb: 2 }}>
        <Box component="form" onSubmit={apply}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
            <TextField
              id="vans-filter-fuel"
              label="Fuel"
              size="small"
              value={draft.fuel}
              onChange={(e) => draft.set(e.target.value)}
              placeholder="diesel, petrol or electric"
              slotProps={{ htmlInput: { "data-testid": "vans-filter-fuel" }, inputLabel: { shrink: true } }}
            />
            <Button type="submit" variant="outlined">
              Apply
            </Button>
            <Button data-testid="vans-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Box>
      </Paper>
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="vans-alert" message={errorText(q.error)} />
      ) : q.data.length === 0 ? (
        <Alert severity="info" data-testid="vans-empty" action={applied ? <Button onClick={clear}>Clear filters</Button> : undefined}>
          {applied ? "No vans match these filters." : "No vans yet. Add the first one with New."}
        </Alert>
      ) : (
        <DataTable path={P} columns={vanColumns} rows={q.data} />
      )}
    </Page>
  );
}

/* ---------- form ---------- */

interface VanDraft {
  plate: string;
  make: string;
  fuel: string;
  tankLitres: string;
}
const emptyVan: VanDraft = { plate: "", make: "", fuel: "", tankLitres: "" };

const useVanDraft = create<{
  values: VanDraft;
  source: string;
  setField: (k: keyof VanDraft, v: string) => void;
  reset: (v: VanDraft, source: string) => void;
}>((set) => ({
  values: emptyVan,
  source: "new",
  setField: (k, v) => set((s) => ({ values: { ...s.values, [k]: v } })),
  reset: (values, source) => set({ values, source }),
}));

function checkVan(v: VanDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!/^[A-Z0-9-]{2,10}$/.test(v.plate)) e.plate = "Plate must be 2 to 10 capital letters, digits or dashes, like AB-123-CD.";
  if (!v.make.trim() || v.make.length > 60) e.make = "Make must be 1 to 60 characters.";
  if (!FUELS.includes(v.fuel as (typeof FUELS)[number])) e.fuel = "Choose diesel, petrol or electric.";
  const t = v.tankLitres.trim();
  if (v.fuel === "electric") {
    if (t) e.tankLitres = "An electric van has no tank: leave this empty.";
  } else if (!t) {
    if (v.fuel) e.tankLitres = "Tank litres is required for a diesel or petrol van.";
  } else if (!/^\d+(\.\d+)?$/.test(t) || Number(t) < 20 || Number(t) > 200) {
    e.tankLitres = "Tank litres must be a number from 20 to 200.";
  }
  return e;
}

export function VanForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const existing = useQuery({
    queryKey: ["van", id],
    queryFn: () => api<Van>(`/vans/${id}`),
    enabled: editing,
  });
  const { values, setField, reset } = useVanDraft();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (editing && existing.data && loadedFor !== existing.data.id) {
      const v = existing.data;
      reset({ plate: v.plate, make: v.make, fuel: v.fuel, tankLitres: v.tankLitres === null ? "" : String(v.tankLitres) }, v.id);
      setLoadedFor(v.id);
    }
  }, [editing, existing.data, loadedFor, reset]);
  useEffect(() => {
    // A half-done new form survives navigation; values left by an edit form do not.
    if (!editing && useVanDraft.getState().source !== "new") reset(emptyVan, "new");
  }, [editing, reset]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Van>(`/vans/${id}`, { method: "PATCH", json: body }) : api<Van>("/vans", { method: "POST", json: body }),
    onSuccess: (van) => {
      queryClient.setQueryData(["van", van.id], van);
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      reset(emptyVan, "new");
      setLoadedFor(null);
      navigate(`/ui/vans/${van.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError("");
    const errs = checkVan(values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const t = values.tankLitres.trim();
    save.mutate({
      plate: values.plate,
      make: values.make,
      fuel: values.fuel,
      tankLitres: t ? Number(t) : null,
    });
  };

  if (editing && existing.isPending) return <Page title="Edit van"><Busy /></Page>;
  if (editing && existing.isError) return <Page title="Edit van"><ErrorAlert testId="vans-alert" message={errorText(existing.error)} /></Page>;
  if (editing && loadedFor !== id) return <Page title="Edit van"><Busy /></Page>;

  return (
    <Page title={editing ? `Edit van ${existing.data?.plate ?? ""}` : "New van"}>
      <Paper variant="outlined" sx={{ p: 2, maxWidth: 520 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2}>
            {formError ? (
              <Alert severity="error" data-testid="vans-form-error">
                {formError}
              </Alert>
            ) : null}
            <Field path={P} name="plate" value={values.plate} onChange={(v) => setField("plate", v)} error={errors.plate} />
            <Field path={P} name="make" value={values.make} onChange={(v) => setField("make", v)} error={errors.make} />
            <Field
              path={P}
              name="fuel"
              value={values.fuel}
              onChange={(v) => setField("fuel", v)}
              error={errors.fuel}
              options={FUELS.map((f) => ({ value: f, label: f }))}
            />
            <Field path={P} name="tankLitres" value={values.tankLitres} onChange={(v) => setField("tankLitres", v)} error={errors.tankLitres} />
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button onClick={() => navigate(editing ? `/ui/vans/${id}` : "/ui/vans")}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Page>
  );
}

/* ---------- detail ---------- */

export function VanDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["van", id], queryFn: () => api<Van>(`/vans/${id}`) });
  const readings = useQuery({
    queryKey: ["van-readings", id],
    queryFn: () => api<Reading[]>(`/vans/${id}/readings`),
  });
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState("");
  const del = useMutation({
    mutationFn: () => api<void>(`/vans/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["van", id] });
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate("/ui/vans");
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(errorText(e));
    },
  });

  if (q.isPending) return <Page title="Van"><Busy /></Page>;
  if (q.isError) return <Page title="Van"><ErrorAlert testId="vans-alert" message={errorText(q.error)} /></Page>;
  const v = q.data;
  const cols = readingColumns(new Map()).filter((c) => c.field !== "vanId");

  return (
    <Page
      title={`Van ${v.plate}`}
      actions={
        <>
          <Button variant="outlined" data-testid="vans-edit" onClick={() => navigate(`/ui/vans/${id}/edit`)}>
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="vans-delete" onClick={() => { setAlert(""); setConfirm(true); }}>
            Delete
          </Button>
        </>
      }
    >
      {alert ? <ErrorAlert testId="vans-alert" message={alert} /> : null}
      <DetailList
        path={P}
        items={[
          ["Id", v.id],
          ["Plate", v.plate],
          ["Make", v.make],
          ["Fuel", v.fuel],
          ["Tank litres", show(v.tankLitres)],
          ["Odometer km", show(v.odometerKm)],
          ["Reading count", show(v.readingCount)],
          ["Litres total", show(v.litresTotal)],
          ["Cost total", show(v.costTotal)],
        ]}
      />
      <Stack direction="row" sx={{ alignItems: "center", mb: 1 }}>
        <Box component="h2" sx={{ typography: "h6", flexGrow: 1, m: 0 }}>
          Readings
        </Box>
        <Button size="small" onClick={() => navigate(`/ui/readings/new?vanId=${id}`)}>
          Add reading
        </Button>
      </Stack>
      {readings.isPending ? (
        <Busy />
      ) : readings.isError ? (
        <ErrorAlert testId="readings-alert" message={errorText(readings.error)} />
      ) : readings.data.length === 0 ? (
        <Alert severity="info">No readings for this van yet.</Alert>
      ) : (
        <DataTable path="readings" columns={cols} rows={readings.data} />
      )}
      <ConfirmDelete
        path={P}
        open={confirm}
        what={`van ${v.plate}`}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </Page>
  );
}
