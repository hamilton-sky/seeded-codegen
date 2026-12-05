import { useState, type FormEvent } from "react";
import { create } from "zustand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import { api, show, type Reading, type Van } from "./api";
import {
  Busy,
  Row,
  ConfirmDelete,
  createDraftStore,
  DescriptionList,
  ErrorAlert,
  NUMBER_RE,
  PageHeader,
  SelectInput,
  Surface,
  TextInput,
  type Draft,
} from "./components";
import { Link, navigate, onLinkClick } from "./router";
import { ReadingsTable } from "./readings";

const FUELS = ["diesel", "petrol", "electric"] as const;

/* ---------- list ---------- */

interface VanListState {
  draftFuel: string;
  fuel: string;
  setDraftFuel: (v: string) => void;
  apply: () => void;
  clear: () => void;
}

const useVanListStore = create<VanListState>((set) => ({
  draftFuel: "",
  fuel: "",
  setDraftFuel: (draftFuel) => set({ draftFuel }),
  apply: () => set((s) => ({ fuel: s.draftFuel.trim() })),
  clear: () => set({ draftFuel: "", fuel: "" }),
}));

export function useVans(fuel = "") {
  return useQuery({
    queryKey: ["vans", { fuel }],
    queryFn: () => api<Van[]>("GET", fuel ? `/vans?fuel=${encodeURIComponent(fuel)}` : "/vans"),
  });
}

function FuelChip({ fuel }: { fuel: string }) {
  const color = fuel === "electric" ? "success" : fuel === "diesel" ? "info" : "warning";
  return <Chip label={fuel} size="small" color={color} variant="outlined" sx={{ height: 20 }} />;
}

export function VansList() {
  const { draftFuel, fuel, setDraftFuel, apply, clear } = useVanListStore();
  const q = useVans(fuel);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply();
  };
  return (
    <>
      <PageHeader
        title="Vans"
        actions={
          <Button variant="contained" data-testid="vans-new" href="/ui/vans/new" onClick={onLinkClick("/ui/vans/new")}>
            New
          </Button>
        }
      />
      <Surface>
        <Box component="form" onSubmit={submit} sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "flex-start" }}>
          <Box sx={{ width: 200 }}>
            <TextInput id="vans-filter-fuel" label="Fuel" value={draftFuel} onChange={setDraftFuel} />
          </Box>
          <Button type="submit" variant="outlined">
            Apply
          </Button>
          <Button type="button" data-testid="vans-clear-filters" onClick={clear}>
            Clear
          </Button>
        </Box>
      </Surface>
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="vans-alert" message={q.error.message} />
      ) : q.data.length === 0 ? (
        <Alert severity="info" data-testid="vans-empty" action={fuel ? <Button onClick={clear}>Clear filters</Button> : undefined}>
          {fuel ? `No vans match these filters (fuel ${fuel}).` : "No vans yet. Add the first one with New."}
        </Alert>
      ) : (
        <TableContainer component={Paper} variant="outlined" data-testid="vans-table">
          <Table size="small">
            <TableHead>
              <TableRow>
                {["Plate", "Make", "Fuel", "Tank litres", "Odometer km", "Reading count", "Litres total", "Cost total"].map((h) => (
                  <TableCell key={h}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {q.data.map((v) => (
                <TableRow key={v.id} data-testid={`vans-row-${v.id}`} hover>
                  <TableCell>
                    <Link to={`/ui/vans/${v.id}`}>{v.plate}</Link>
                  </TableCell>
                  <TableCell>{v.make}</TableCell>
                  <TableCell>{v.fuel}</TableCell>
                  <TableCell>{show(v.tankLitres)}</TableCell>
                  <TableCell>{show(v.odometerKm)}</TableCell>
                  <TableCell>{show(v.readingCount)}</TableCell>
                  <TableCell>{show(v.litresTotal)}</TableCell>
                  <TableCell>{show(v.costTotal)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}

/* ---------- detail ---------- */

export function VanDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["van", id], queryFn: () => api<Van>("GET", `/vans/${id}`) });
  const readings = useQuery({
    queryKey: ["vanReadings", id],
    queryFn: () => api<Reading[]>("GET", `/vans/${id}/readings`),
    enabled: q.isSuccess,
  });
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/vans/${id}`),
    onSuccess: () => {
      setConfirm(false);
      qc.setQueryData<Van[]>(["vans", { fuel: "" }], (old) => old?.filter((v) => v.id !== id));
      navigate("/ui/vans");
      qc.removeQueries({ queryKey: ["van", id] });
      void qc.invalidateQueries({ queryKey: ["vans"] });
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(e.message);
    },
  });

  if (q.isPending) return <Busy rows={6} />;
  if (q.isError) return <ErrorAlert testId="vans-alert" message={q.error.message} />;
  const v = q.data;
  return (
    <>
      <PageHeader
        title={
          <Row alignItems="center">
            <span>{v.plate}</span>
            <FuelChip fuel={v.fuel} />
          </Row>
        }
        actions={
          <>
            <Button variant="outlined" data-testid="vans-edit" href={`/ui/vans/${id}/edit`} onClick={onLinkClick(`/ui/vans/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid="vans-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alert && <ErrorAlert testId="vans-alert" message={alert} />}
      <Surface>
        <DescriptionList
          testId="vans-detail"
          pairs={[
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
      </Surface>
      <Row alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
        <Typography variant="h6" component="h2">
          Readings
        </Typography>
        <Button size="small" href={`/ui/readings/new?vanId=${id}`} onClick={onLinkClick(`/ui/readings/new?vanId=${id}`)}>
          Add reading
        </Button>
      </Row>
      {readings.isPending ? (
        <Busy rows={2} />
      ) : readings.isError ? (
        <Alert severity="error">{readings.error.message}</Alert>
      ) : readings.data.length === 0 ? (
        <Typography color="text.secondary">No readings for this van yet.</Typography>
      ) : (
        <ReadingsTable rows={readings.data} hideVan />
      )}
      <ConfirmDelete
        open={confirm}
        title={`Delete van ${v.plate}?`}
        testId="vans-confirm-delete"
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

/* ---------- form ---------- */

const useVanDrafts = createDraftStore();

function vanToDraft(v?: Van): Draft {
  return {
    plate: v?.plate ?? "",
    make: v?.make ?? "",
    fuel: v?.fuel ?? "",
    tankLitres: v?.tankLitres == null ? "" : String(v.tankLitres),
  };
}

function validateVan(d: Draft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!d.plate) errors.plate = "Plate is required.";
  else if (!/^[A-Z0-9-]{2,10}$/.test(d.plate))
    errors.plate = "Plate must be 2 to 10 capital letters, digits or dashes, like AB-123-CD.";
  if (!d.make.trim()) errors.make = "Make is required.";
  else if (d.make.length > 60) errors.make = "Make must be at most 60 characters.";
  if (!d.fuel) errors.fuel = "Fuel is required.";
  else if (!(FUELS as readonly string[]).includes(d.fuel)) errors.fuel = "Fuel must be diesel, petrol or electric.";
  const t = d.tankLitres.trim();
  if (d.fuel === "electric") {
    if (t) errors.tankLitres = "An electric van has no tank: leave this empty.";
  } else if (!t) {
    if (d.fuel) errors.tankLitres = "Tank litres is required for a diesel or petrol van.";
  } else if (!NUMBER_RE.test(t)) errors.tankLitres = "Tank litres must be a number.";
  else if (Number(t) < 20 || Number(t) > 200) errors.tankLitres = "Tank litres must be between 20 and 200.";
  return errors;
}

export function VanForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const existing = useQuery({
    queryKey: ["van", id],
    queryFn: () => api<Van>("GET", `/vans/${id}`),
    enabled: Boolean(id),
  });
  const key = id ?? "new";
  const draft = useVanDrafts((s) => s.drafts[key]);
  const setField = useVanDrafts((s) => s.setField);
  const clearDraft = useVanDrafts((s) => s.clear);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) => (id ? api<Van>("PATCH", `/vans/${id}`, body) : api<Van>("POST", "/vans", body)),
    onSuccess: (van) => {
      qc.setQueryData(["van", van.id], van);
      void qc.invalidateQueries({ queryKey: ["vans"] });
      clearDraft(key);
      navigate(`/ui/vans/${van.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  if (id && existing.isPending) return <Busy rows={5} />;
  if (id && existing.isError) return <ErrorAlert testId="vans-alert" message={existing.error.message} />;
  const base = vanToDraft(existing.data);
  const values = draft ?? base;
  const set = (field: string) => (value: string) => setField(key, base, field, value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs = validateVan(values);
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

  return (
    <>
      <PageHeader title={id ? `Edit van ${existing.data?.plate ?? ""}` : "New van"} />
      <Surface>
        <Box component="form" noValidate onSubmit={submit} sx={{ display: "grid", gap: 2, maxWidth: 520 }}>
          {formError && <ErrorAlert testId="vans-form-error" message={formError} />}
          <TextInput id="vans-field-plate" label="Plate" value={values.plate} onChange={set("plate")} error={errors.plate} />
          <TextInput id="vans-field-make" label="Make" value={values.make} onChange={set("make")} error={errors.make} />
          <SelectInput
            id="vans-field-fuel"
            label="Fuel"
            value={values.fuel}
            onChange={set("fuel")}
            error={errors.fuel}
            options={FUELS.map((f) => ({ value: f, label: f }))}
          />
          <TextInput
            id="vans-field-tankLitres"
            label="Tank litres"
            value={values.tankLitres}
            onChange={set("tankLitres")}
            error={errors.tankLitres}
          />
          <Row>
            <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Button
              href={id ? `/ui/vans/${id}` : "/ui/vans"}
              onClick={onLinkClick(id ? `/ui/vans/${id}` : "/ui/vans")}
            >
              Cancel
            </Button>
          </Row>
        </Box>
      </Surface>
    </>
  );
}
