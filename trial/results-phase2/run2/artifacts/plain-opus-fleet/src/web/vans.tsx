import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import { ApiError, FUELS, api, navigate, parseNumber, queryClient, show, type Fuel, type Reading, type Van } from "./lib";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  Field,
  FilterInput,
  Page,
  SelectField,
  type Column,
} from "./ui";

const P = "vans";

export function useVans(fuel?: string) {
  const qs = fuel ? `?fuel=${encodeURIComponent(fuel)}` : "";
  return useQuery({ queryKey: ["vans", fuel ?? ""], queryFn: () => api<Van[]>("GET", `/vans${qs}`) });
}

function fuelChip(f: Fuel) {
  const color = f === "electric" ? "success" : f === "diesel" ? "warning" : "info";
  return <Chip size="small" variant="outlined" color={color} label={f} sx={{ height: 20 }} />;
}

const columns: Column<Van>[] = [
  { label: "Plate", value: (v) => v.plate },
  { label: "Make", value: (v) => v.make },
  { label: "Fuel", value: (v) => <span data-value={v.fuel}>{fuelChip(v.fuel)}</span> },
  { label: "Tank litres", value: (v) => show(v.tankLitres), align: "right" },
  { label: "Odometer km", value: (v) => show(v.odometerKm), align: "right" },
  { label: "Reading count", value: (v) => show(v.readingCount), align: "right" },
  { label: "Litres total", value: (v) => show(v.litresTotal), align: "right" },
  { label: "Cost total", value: (v) => show(v.costTotal), align: "right" },
];

/* ---------- list ---------- */

interface VanFilterDraft {
  fuel: string;
  set: (fuel: string) => void;
}
const useVanFilterDraft = create<VanFilterDraft>((set) => ({ fuel: "", set: (fuel) => set({ fuel }) }));

export function VanList({ search }: { search: URLSearchParams }) {
  const fuel = search.get("fuel") ?? "";
  const draft = useVanFilterDraft();
  useEffect(() => {
    draft.set(fuel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuel]);
  const q = useVans(fuel || undefined);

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
        <Button variant="contained" data-testid="vans-new" href="/ui/vans/new" onClick={(e) => { e.preventDefault(); navigate("/ui/vans/new"); }}>
          New
        </Button>
      }
    >
      <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5 }}>
        <Stack component="form" direction="row" spacing={1} onSubmit={apply} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
          <FilterInput id="vans-filter-fuel" label="Fuel" value={draft.fuel} onChange={draft.set} placeholder="diesel, petrol or electric" />
          <Button type="submit" variant="outlined">
            Apply
          </Button>
          <Button type="button" data-testid="vans-clear-filters" onClick={clear}>
            Clear
          </Button>
        </Stack>
      </Paper>
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="vans-alert" message={q.error.message} />
      ) : q.data.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, textAlign: "center" }} data-testid="vans-empty">
          {fuel ? (
            <>
              <Typography sx={{ mb: 1 }}>No vans match these filters.</Typography>
              <Button onClick={clear}>Clear filters</Button>
            </>
          ) : (
            <Typography>No vans yet. Add the first one with New.</Typography>
          )}
        </Paper>
      ) : (
        <DataTable path="vans" rows={q.data} columns={columns} href={(v) => `/ui/vans/${v.id}`} />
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
const emptyDraft: VanDraft = { plate: "", make: "", fuel: "", tankLitres: "" };

interface VanFormStore {
  drafts: Record<string, VanDraft>;
  setDraft: (key: string, d: VanDraft) => void;
  drop: (key: string) => void;
}
const useVanForm = create<VanFormStore>((set) => ({
  drafts: {},
  setDraft: (key, d) => set((s) => ({ drafts: { ...s.drafts, [key]: d } })),
  drop: (key) =>
    set((s) => {
      const drafts = { ...s.drafts };
      delete drafts[key];
      return { drafts };
    }),
}));

function check(d: VanDraft): [Record<string, string>, Record<string, unknown> | null] {
  const errors: Record<string, string> = {};
  if (!/^[A-Z0-9-]{2,10}$/.test(d.plate)) {
    errors.plate = "Plate must be 2 to 10 capital letters, digits or dashes, like AB-123-CD.";
  }
  if (d.make.trim().length < 1 || d.make.length > 60) errors.make = "Make must be 1 to 60 characters.";
  if (!FUELS.includes(d.fuel as Fuel)) errors.fuel = "Choose a fuel.";
  let tank: number | null = null;
  if (d.fuel === "electric") {
    if (d.tankLitres.trim() !== "") errors.tankLitres = "An electric van has no tank.";
  } else {
    if (d.tankLitres.trim() === "") {
      if (d.fuel) errors.tankLitres = "Tank litres is required for a diesel or petrol van.";
    } else {
      tank = parseNumber(d.tankLitres);
      if (tank === null) errors.tankLitres = "Tank litres must be a number.";
      else if (tank < 20 || tank > 200) errors.tankLitres = "Tank litres must be from 20 to 200.";
    }
  }
  if (Object.keys(errors).length) return [errors, null];
  return [{}, { plate: d.plate, make: d.make, fuel: d.fuel, tankLitres: d.fuel === "electric" ? null : tank }];
}

export function VanForm({ id }: { id?: string }) {
  const key = id ?? "new";
  const existing = useQuery({
    queryKey: ["van", id],
    queryFn: () => api<Van>("GET", `/vans/${id}`),
    enabled: Boolean(id),
  });
  const store = useVanForm();
  const draft = store.drafts[key];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      if (!useVanForm.getState().drafts[key]) store.setDraft(key, emptyDraft);
    } else if (existing.data) {
      const v = existing.data;
      store.setDraft(key, {
        plate: v.plate,
        make: v.make,
        fuel: v.fuel,
        tankLitres: v.tankLitres === null ? "" : String(v.tankLitres),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, existing.data]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Van>("PATCH", `/vans/${id}`, body) : api<Van>("POST", "/vans", body),
    onSuccess: (v) => {
      queryClient.setQueryData(["van", v.id], v);
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      store.drop(key);
      navigate(`/ui/vans/${v.id}`);
    },
    onError: (e: Error) => setFormError(e.message),
  });

  if (id && existing.isPending) return <Busy />;
  if (id && existing.isError) return <ErrorAlert testId="vans-alert" message={existing.error.message} />;
  const d = draft ?? emptyDraft;
  const set = (patch: Partial<VanDraft>) => store.setDraft(key, { ...d, ...patch });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const [errs, body] = check(d);
    setErrors(errs);
    if (body) save.mutate(body);
  };

  return (
    <Page title={id ? `Edit van ${existing.data?.plate ?? ""}` : "New van"}>
      <Paper variant="outlined" sx={{ p: 2, maxWidth: 560 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2}>
            {formError && (
              <Alert severity="error" data-testid="vans-form-error" role="alert">
                {formError}
              </Alert>
            )}
            <Field path={P} name="plate" label="Plate" value={d.plate} onChange={(v) => set({ plate: v })} error={errors.plate} placeholder="AB-123-CD" />
            <Field path={P} name="make" label="Make" value={d.make} onChange={(v) => set({ make: v })} error={errors.make} />
            <SelectField
              path={P}
              name="fuel"
              label="Fuel"
              value={d.fuel}
              onChange={(v) => set({ fuel: v, tankLitres: v === "electric" ? "" : d.tankLitres })}
              options={FUELS.map((f) => ({ value: f, text: f }))}
              error={errors.fuel}
            />
            <Field
              path={P}
              name="tankLitres"
              label="Tank litres"
              value={d.tankLitres}
              onChange={(v) => set({ tankLitres: v })}
              error={errors.tankLitres}
              helper={d.fuel === "electric" ? "Electric vans have no tank: leave this empty." : "20 to 200 litres."}
            />
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
                {id ? "Save" : "Create"}
              </Button>
              <Button onClick={() => navigate(id ? `/ui/vans/${id}` : "/ui/vans")}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Page>
  );
}

/* ---------- detail ---------- */

export function VanDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["van", id], queryFn: () => api<Van>("GET", `/vans/${id}`) });
  const readings = useQuery({
    queryKey: ["readings", "van", id],
    queryFn: () => api<Reading[]>("GET", `/vans/${id}/readings`),
    enabled: q.isSuccess,
  });
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/vans/${id}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["van", id] });
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate("/ui/vans");
    },
    onError: (e: Error) => {
      setConfirm(false);
      setAlert(e.message);
    },
  });

  if (q.isPending) return <Busy />;
  if (q.isError) return <ErrorAlert testId="vans-alert" message={q.error.message} />;
  const v = q.data;
  return (
    <Page
      title={`Van ${v.plate}`}
      actions={
        <>
          <Button variant="outlined" data-testid="vans-edit" onClick={() => navigate(`/ui/vans/${id}/edit`)}>
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="vans-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </>
      }
    >
      {alert && <ErrorAlert testId="vans-alert" message={alert} />}
      <DetailList
        path="vans"
        items={[
          ["Id", v.id],
          ["Plate", v.plate],
          ["Make", v.make],
          ["Fuel", v.fuel],
          ["Tank litres", v.tankLitres],
          ["Odometer km", v.odometerKm],
          ["Reading count", v.readingCount],
          ["Litres total", v.litresTotal],
          ["Cost total", v.costTotal],
        ]}
      />
      <Stack direction="row" sx={{ mb: 1, justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="h6" component="h2">
          Readings
        </Typography>
        <Button size="small" onClick={() => navigate(`/ui/readings/new?vanId=${id}`)}>
          Add reading
        </Button>
      </Stack>
      {readings.isPending ? (
        <Busy rows={2} />
      ) : readings.isError ? (
        <ErrorAlert testId="readings-alert" message={readings.error.message} />
      ) : readings.data.length === 0 ? (
        <Typography color="text.secondary">No readings for this van yet.</Typography>
      ) : (
        <DataTable
          path="readings"
          rows={readings.data}
          href={(r) => `/ui/readings/${r.id}`}
          columns={[
            { label: "Read at", value: (r) => r.readAt },
            { label: "Odometer km", value: (r) => show(r.odometerKm), align: "right" },
            { label: "Litres", value: (r) => show(r.litres), align: "right" },
            { label: "Cost", value: (r) => show(r.cost), align: "right" },
            { label: "Driver", value: (r) => r.driver },
          ]}
        />
      )}
      <ConfirmDelete
        path="vans"
        open={confirm}
        what={`van ${v.plate}`}
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </Page>
  );
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
